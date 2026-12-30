import {
  bySizing,
  iconSizeFor,
  mapLayout,
  TOUCH_TARGET,
  type ControlSizing,
  type LayoutValue,
  type SizingValue,
} from "@/components/ui/control-geometry";
import { initialUiBaseFontSize } from "@/constants/presentation";
import { ROW_HEIGHTS, TIGHT_ROW_HEIGHTS } from "@/styles/density";
import { SPACING, type Theme } from "@/styles/theme";

/**
 * The sidebar list's shared measurements: how tall each kind of item is, where a section's
 * content starts and ends around them, and the right rail every trailing glyph sits on.
 *
 * Sections are spaced on what the eye sees, by two distances. A section title's line sits
 * `TITLE_TO_CONTENT` above the first glyph under it (an icon, an avatar, a project tile), and
 * `SECTION_TO_TITLE` below the last glyph or text line of the section before. Each kind of item
 * holds its glyphs at its own depth in its box, which follows from the kind's height, glyph and
 * padding below; a section body's lead and tail are those distances less the kind's depth, so the
 * visible spacing is the same whatever the first and last items are.
 *
 * Pointer-sized, a rule sets sections apart, and a folded bar stacks on the next one. Touch-sized
 * there are no rules, and a folded bar ends its section like an open one.
 */

/**
 * Keep rows at their default size when text is made smaller. Scale 1 is this platform's default
 * interface size (`initialUiBaseFontSize`), so the sidebar matches the unscaled layout at every
 * platform's default.
 */
function sidebarScale(
  baseFontSize: number,
  defaultFontSize: number = initialUiBaseFontSize,
): number {
  return Math.max(1, baseFontSize / defaultFontSize);
}

function scaleSidebarMetric(value: number, scale: number): number {
  return Math.round(value * scale);
}

/**
 * Fork: the Sidebar row spacing slider, as a ratio of its 100% default. The appearance updater
 * scales `theme.sidebarSpacing` by it, so the ratio reads back from any step.
 */
export function sidebarSpacingRatio(theme: Pick<Theme, "sidebarSpacing">): number {
  return theme.sidebarSpacing[4] / SPACING[4];
}

/** The share of the default spacing the sidebar keeps at 0%. */
const MIN_SIDEBAR_SPACING_SHARE = 0.1875;

/**
 * How much of its default padding and section spacing the sidebar keeps at a slider ratio: all of
 * it at 100%, `MIN_SIDEBAR_SPACING_SHARE` at 0%, and a little more up to 125%. Each section
 * distance that would go negative is clamped at zero on its own (see `lead` and `tail`). Glyphs
 * and text lines are not spacing, so they keep their size.
 */
function sidebarSpacingShare(ratio: number): number {
  const clamped = Math.min(1.25, Math.max(0, ratio));
  if (clamped <= 1) return MIN_SIDEBAR_SPACING_SHARE + (1 - MIN_SIDEBAR_SPACING_SHARE) * clamped;
  return 1 + 0.75 * (clamped - 1);
}

/** Apple's minimum touch hit region, the smallest touch control upstream draws. */
const MIN_TOUCH_HIT = 28;

/** What a sidebar list item is, as far as the spacing around it goes. */
export type SidebarItemKind = "row" | "headerRow" | "groupHeader" | "link";

// Pointer-sized, these are the desktop's spacing as it was drawn before the model named them, kept
// to the pixel; they are off the spacing scale.
/** From a section title's line to the top of the first glyph under it. */
const TITLE_TO_CONTENT: SizingValue = { touch: SPACING[4], pointer: 21 };
/** From a section's last glyph or text line to the next section title's line. */
const SECTION_TO_TITLE: SizingValue = { touch: SPACING[8], pointer: 29 };

/**
 * A section title's line. A link's label is counted at this line too; it sets no line height of
 * its own and is centred in the link, so the font's line only moves it within its box.
 */
const SIDEBAR_TEXT_LINE = 16;
/** Above and below a section title's line, inside its bar. Touch-sized the bar leans on its body. */
const TITLE_PADDINGS = {
  touch: { above: SPACING[4], below: SPACING[1] },
  pointer: { above: SPACING[2], below: SPACING[2] },
} as const;
/** The rule on top of a ruled section's bar. Set touch to 1 to draw the rules there too. */
const SECTION_RULES: SizingValue = { touch: 0, pointer: 1 };
/** The glyph that starts every kind of item: a row's avatar, a plugin icon, a project tile. */
const LEADING_GLYPH = iconSizeFor("md");
/** A workspace row's padding, above its title line and below its last line. */
const SIDEBAR_ROW_PADDING = SPACING[2];
/** A workspace row's title line, which centres its avatar. */
const SIDEBAR_ROW_TITLE_LINE = 20;
/** A workspace row's meta line, under its title. */
const SIDEBAR_ROW_META_LINE = 16;
/**
 * A one-line sidebar row, such as a plugin item. Touch-sized it is a workspace row without its
 * meta line; pointer-sized it is a tight row.
 */
const ONE_LINE_ROW_HEIGHTS: SizingValue = {
  touch: SIDEBAR_ROW_PADDING + SIDEBAR_ROW_TITLE_LINE + SIDEBAR_ROW_PADDING,
  pointer: TIGHT_ROW_HEIGHTS.pointer,
};

function perSizing(value: (sizing: ControlSizing) => number): SizingValue {
  return { touch: value("touch"), pointer: value("pointer") };
}

const SECTION_HEADER_HEIGHTS = perSizing(
  (sizing) => TITLE_PADDINGS[sizing].above + SIDEBAR_TEXT_LINE + TITLE_PADDINGS[sizing].below,
);

const SECTION_HEADER_TOUCH_REACH = (TOUCH_TARGET - SECTION_HEADER_HEIGHTS.touch) / 2;

/** The space every group block ends with, open or folded. */
const SIDEBAR_GROUP_PADDING = SPACING[3.5];
/**
 * Touch-sized, a group header's press area reaches up across the group padding above it at 0%,
 * which is empty: the block before ends with it, and nothing there reaches down. Below it there is
 * only an item gap when the group is open, so the press area does not reach down.
 */
const GROUP_HEADER_TOUCH_REACH = SIDEBAR_GROUP_PADDING * MIN_SIDEBAR_SPACING_SHARE;

export const SIDEBAR_SECTION_RULE = bySizing(SECTION_RULES);
/** Under a folded bar: touch-sized its title ends the section as an open section's content does. */
const SIDEBAR_FOLDED_SECTION_TAIL = bySizing({
  touch: SECTION_TO_TITLE.touch - TITLE_PADDINGS.touch.below - TITLE_PADDINGS.touch.above,
  pointer: 0,
});
export const SIDEBAR_ONE_LINE_ROW_HEIGHT = bySizing(ONE_LINE_ROW_HEIGHTS);
/** The space under every row, link and group header. */
const SIDEBAR_ITEM_GAP = SPACING[0.5];
/** Each item's press area reaches across its half of the gaps beside it. */
export const SIDEBAR_ITEM_HIT_SLOP = { top: SIDEBAR_ITEM_GAP / 2, bottom: SIDEBAR_ITEM_GAP / 2 };

/**
 * The sidebar's measurements at an interface font size and, in the fork, a Sidebar row spacing
 * ratio (`sidebarSpacingRatio`). Below 100% rows, headers and section gaps tighten on touch and
 * pointer sizing alike; at 100% every value is upstream's.
 */
export function sidebarMetrics(
  baseFontSize: number,
  defaultFontSize = initialUiBaseFontSize,
  spacingRatio = 1,
) {
  const scale = sidebarScale(baseFontSize, defaultFontSize);
  const share = sidebarSpacingShare(spacingRatio);
  // The row's text lines give up at most 2px and 1px at 0%, and never grow past their default.
  const tightness = 1 - Math.min(1, Math.max(0, spacingRatio));
  const px = (value: number) => scaleSidebarMetric(value, scale);
  const spaced = (value: number) => px(value) * share;
  const scaled = (values: SizingValue) => perSizing((sizing) => px(values[sizing]));
  const titleLine = px(SIDEBAR_ROW_TITLE_LINE - 2 * tightness);
  const rowPadding = spaced(SIDEBAR_ROW_PADDING);
  const itemGap = spaced(SIDEBAR_ITEM_GAP);
  const textLine = px(SIDEBAR_TEXT_LINE);
  /**
   * A box that keeps `content` and only the slider's share of the padding around it. Touch-sized
   * its press area, the box plus `touchSlop` beyond it, never drops below `MIN_TOUCH_HIT`.
   */
  function spacedBox(heights: SizingValue, content: SizingValue, touchSlop = 0) {
    return perSizing((sizing) => {
      const box = content[sizing] + (heights[sizing] - content[sizing]) * share;
      return sizing === "touch" ? Math.max(box, MIN_TOUCH_HIT - touchSlop) : box;
    });
  }
  const textContent = { touch: textLine, pointer: textLine };
  const heights = {
    headerRow: spacedBox(scaled(ONE_LINE_ROW_HEIGHTS), LEADING_GLYPH),
    // At 0% a folded group's header, gap and padding add up to a one-line row and its gap.
    groupHeader: spacedBox(
      scaled({ touch: TOUCH_TARGET, pointer: 30 }),
      LEADING_GLYPH,
      GROUP_HEADER_TOUCH_REACH,
    ),
    link: spacedBox(scaled({ touch: 36, pointer: 24 }), textContent),
  };
  // A row's minimum is its title line plus the slider's share of the rest.
  const rowHeights = perSizing((sizing) => {
    const box = titleLine + (px(ROW_HEIGHTS[sizing]) - px(SIDEBAR_ROW_TITLE_LINE)) * share;
    return sizing === "touch" ? Math.max(box, MIN_TOUCH_HIT) : box;
  });
  const above = perSizing((sizing) => spaced(TITLE_PADDINGS[sizing].above));
  const below = perSizing((sizing) => spaced(TITLE_PADDINGS[sizing].below));
  // A touch bar's press area reaches `sectionHeaderHitSlop` past it on each side.
  const bar = spacedBox(
    scaled(SECTION_HEADER_HEIGHTS),
    textContent,
    2 * SECTION_HEADER_TOUCH_REACH,
  );

  function inset(kind: SidebarItemKind, sizing: ControlSizing, edge: "first" | "last") {
    const glyph = LEADING_GLYPH[sizing];
    if (kind === "row") {
      // Touch rows end on the metadata line. Pointer rows end on the avatar.
      if (edge === "last" && sizing === "touch") return rowPadding;
      return rowPadding + (titleLine - glyph) / 2;
    }
    const content = kind === "link" ? textLine : glyph;
    return (heights[kind][sizing] - content) / 2;
  }
  // A tight slider at a large font can ask for less than nothing: the text line's centring does
  // not shrink with the spacing. The section then keeps its content flush instead.
  function lead(kind: SidebarItemKind) {
    return bySizing(
      perSizing((sizing) =>
        Math.max(
          0,
          spaced(TITLE_TO_CONTENT[sizing]) - below[sizing] - inset(kind, sizing, "first"),
        ),
      ),
    );
  }
  function tail(kind: SidebarItemKind) {
    return bySizing(
      perSizing((sizing) =>
        Math.max(
          0,
          spaced(SECTION_TO_TITLE[sizing]) -
            inset(kind, sizing, "last") -
            itemGap -
            SECTION_RULES[sizing] -
            above[sizing],
        ),
      ),
    );
  }
  return {
    scale,
    titleLine,
    rowPadding,
    itemGap,
    textLine,
    lead,
    tail,
    metaLine: px(SIDEBAR_ROW_META_LINE - tightness),
    groupFontSize: px(13),
    compactPadding: spaced(SPACING[1]),
    groupPadding: spaced(SIDEBAR_GROUP_PADDING),
    rowHeight: bySizing(rowHeights),
    groupHeight: bySizing(heights.groupHeader),
    /** Per sizing, for a control that spans a group header, such as its touch '+'. */
    groupHeights: heights.groupHeader,
    linkHeight: bySizing(heights.link),
    compactHeight: bySizing(heights.headerRow),
    sectionHeight: bySizing(bar),
    sectionTop: bySizing(above),
    sectionBottom: bySizing(below),
    foldedTail: mapLayout(
      SIDEBAR_FOLDED_SECTION_TAIL,
      (height) => scaleSidebarMetric(height, scale) * share,
    ),
    ruledHeight: bySizing(perSizing((sizing) => bar[sizing] + SECTION_RULES[sizing])),
  };
}

/** Touch-sized, a bar's press area reaches a touch target's height around the drawn bar. */
export function sectionHeaderHitSlop(sizing: ControlSizing): {
  top: number;
  bottom: number;
} {
  const reach = sizing === "touch" ? SECTION_HEADER_TOUCH_REACH : 0;
  return { top: reach, bottom: reach };
}

/** Touch-sized, a group header's press area reaches into the empty group padding above it. */
export function groupHeaderHitSlop(sizing: ControlSizing): { top: number; bottom: number } {
  return { top: sizing === "touch" ? GROUP_HEADER_TOUCH_REACH : 0, bottom: 0 };
}

/**
 * Under a line of `height` that leads the list and centres a glyph of `glyph`, such as the phone
 * list's close button line: the first bar follows it as it follows a section. The section spacing
 * follows the fork's Sidebar row spacing ratio; the line itself does not.
 */
export function leadingLineGap(height: number, glyph: SizingValue, spacingRatio = 1): LayoutValue {
  const share = sidebarSpacingShare(spacingRatio);
  return bySizing(
    perSizing((sizing) =>
      Math.max(
        0,
        SECTION_TO_TITLE[sizing] * share -
          (height - glyph[sizing]) / 2 -
          SECTION_RULES[sizing] -
          TITLE_PADDINGS[sizing].above * share,
      ),
    ),
  );
}

/** `sidebarMetrics` for a theme: its interface font size and Sidebar row spacing. */
export function sidebarMetricsForTheme(theme: Pick<Theme, "fontSize" | "sidebarSpacing">) {
  return sidebarMetrics(theme.fontSize.base, initialUiBaseFontSize, sidebarSpacingRatio(theme));
}

/**
 * Rows, links, group headers and section headers end their content this far in from a row's
 * box, so text such as a row's time ends on one right rail.
 */
export const SIDEBAR_CONTENT_END_INSET = 12;

/** Trailing glyphs centre this far in from the content's end: a row kebab's place. */
export const TRAILING_GLYPH_INSET = 2;

/**
 * The right margin that centres a trailing control of this box size on the sidebar's glyph rail,
 * when its container ends at `SIDEBAR_CONTENT_END_INSET`. The box grows out from the glyph; the
 * glyph stays put.
 */
export function trailingRailMargin(boxSize: SizingValue): LayoutValue {
  return bySizing({
    touch: TRAILING_GLYPH_INSET - boxSize.touch / 2,
    pointer: TRAILING_GLYPH_INSET - boxSize.pointer / 2,
  });
}

/** Space between adjacent trailing controls on a pointer project header (`+` and chevron). */
export const SIDEBAR_TRAILING_CONTROL_GAP = 2;

/**
 * A section header's action, such as the Workspaces display menu, centred on the trailing glyph rail.
 */
export function sectionActionSlot(boxSize: SizingValue | number) {
  const boxes = typeof boxSize === "number" ? { touch: boxSize, pointer: boxSize } : boxSize;
  return {
    width: bySizing(boxes),
    alignItems: "center",
    marginRight: trailingRailMargin(boxes),
  } as const;
}

/**
 * A chevron's ink reaches a quarter of its icon size past its centre: Lucide draws it from 6 to
 * 18 of 24. That ink edge is the rail's visible right edge.
 */
function railInkReach(sizing: ControlSizing): number {
  return iconSizeFor("sm")[sizing] / 4;
}

/** Optical: a glyph's ink ends about this far inside its text box. */
const TEXT_SIDE_BEARING = 0.5;

/**
 * The right margin that ends right-aligned trailing text, such as a row's time or diff, where
 * the rail's glyphs visibly end rather than where their boxes do.
 */
export const TRAILING_TEXT_END_MARGIN: LayoutValue = bySizing({
  touch: TRAILING_GLYPH_INSET - railInkReach("touch") - TEXT_SIDE_BEARING,
  pointer: TRAILING_GLYPH_INSET - railInkReach("pointer") - TEXT_SIDE_BEARING,
});

/** How far that trailing text reaches past its slot's end, for whatever must cover it. */
export const TRAILING_TEXT_OVERHANG: LayoutValue = mapLayout(
  TRAILING_TEXT_END_MARGIN,
  (margin) => -margin,
);
