/** Shared geometry for menu rows and controls that align with them. */
import { bySizing, type LayoutValue } from "@/components/ui/control-geometry";
import { density, TIGHT_ROW_HEIGHTS } from "@/styles/density";
import type { Theme } from "@/styles/theme";

/** A menu row is a tight row: touch-sized wherever controls are (see `resolveControlSizing`). */
export const MENU_ITEM_HEIGHT = density.tightRowHeight;

/** `MENU_ITEM_HEIGHT` with the pointer size following interface airiness (`theme.uiRow`). */
export function airyMenuItemHeight(theme: Theme): LayoutValue {
  return bySizing({ touch: TIGHT_ROW_HEIGHTS.touch, pointer: theme.uiRow.tightHeight });
}
