import { useSplitView } from "../layout/split-view";
import { todayColumns } from "./wide-layout";

/** How Today and Review share this window. `review` is false on a phone. */
export function useTodayColumns() {
  const { split, windowWidth, inboxWidth, foldGap, foldActive } = useSplitView();
  return split
    ? todayColumns(windowWidth, foldActive ? { start: inboxWidth, gap: foldGap } : null)
    : { today: windowWidth, gap: 0, review: false };
}
