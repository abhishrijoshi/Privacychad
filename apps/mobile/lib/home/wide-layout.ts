import { READABLE_COLUMN_WIDTH } from "../layout/adaptive-layout";
import type { FoldRegion } from "../layout/fold-regions";

const RAIL_WIDTH = 104;
const COMPACT_RAIL_WIDTH = 72;
/** Below this the rail gives up room so a list and what it opens still fit beside each other. */
const FULL_RAIL_WINDOW = 840;

const TODAY_MIN_WIDTH = 320;
const TODAY_MAX_WIDTH = 424;
const REVIEW_MIN_WIDTH = 360;

export function homeRailWidth(windowWidth: number): number {
  return windowWidth >= FULL_RAIL_WINDOW ? RAIL_WIDTH : COMPACT_RAIL_WIDTH;
}

/** Fold regions measured from the rail's inner edge, which is on the start side. */
export function foldsBesideRail(
  regions: FoldRegion[],
  windowWidth: number,
  railWidth: number,
  rtl: boolean,
): FoldRegion[] {
  return regions.map((region) => ({
    ...region,
    x: (rtl ? windowWidth - region.x - region.width : region.x) - railWidth,
  }));
}

/**
 * Today and Review in the room beside the rail. `review` is false when they do not fit beside each
 * other, and Review opens as a sheet instead. A book-like fold puts one on each side of the hinge.
 */
export function todayColumns(
  room: number,
  fold: { start: number; gap: number } | null,
): { today: number; gap: number; review: boolean } {
  if (fold) return { today: fold.start, gap: fold.gap, review: true };
  if (room < TODAY_MIN_WIDTH + REVIEW_MIN_WIDTH)
    return { today: Math.min(room, READABLE_COLUMN_WIDTH), gap: 0, review: false };
  const preferred = Math.max(TODAY_MIN_WIDTH, Math.round(room * 0.45));
  return {
    today: Math.min(TODAY_MAX_WIDTH, preferred, room - REVIEW_MIN_WIDTH),
    gap: 0,
    review: true,
  };
}
