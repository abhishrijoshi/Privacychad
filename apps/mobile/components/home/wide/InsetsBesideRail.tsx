import type { ReactNode } from "react";
import { useMemo } from "react";
import { I18nManager } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * The rail already clears a cutout on its side, so what sits beside it must not leave that room
 * again. Always in the tree, so folding the window keeps the children.
 */
export function InsetsBesideRail({ rail, children }: { rail: boolean; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const beside = useMemo(
    () => (rail ? { ...insets, [I18nManager.isRTL ? "right" : "left"]: 0 } : insets),
    [insets, rail],
  );
  return <SafeAreaInsetsContext value={beside}>{children}</SafeAreaInsetsContext>;
}
