import type { HomePalette } from "@rakazo/ui-tokens/home-palette";
import { homePalette } from "@rakazo/ui-tokens/home-palette";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Platform } from "react-native";
import { getCachedColorTheme, tokensForTheme } from "../appearance/appearance";
import type { AppDesign } from "../appearance/design";
import { designPreference, glassPreference } from "../appearance/design";
import { useResolvedAppearance } from "../native/native";

/** Which of the two designs the app shows. */
export function useAppDesign(): AppDesign {
  return useSyncExternalStore(
    designPreference.subscribe,
    designPreference.get,
    designPreference.get,
  );
}

/** Every colour the Today design draws with, for the chosen theme and light or dark. */
export function useHomePalette(): HomePalette {
  const appearance = useResolvedAppearance();
  const theme = getCachedColorTheme();
  return useMemo(
    () => homePalette(tokensForTheme(appearance, theme), theme, appearance),
    [appearance, theme],
  );
}

/** Android draws a live blur from version 12 (API 31). */
const CAN_BLUR = Platform.OS !== "android" || Number(Platform.Version) >= 31;

/** True when the person turned glass on and this phone can draw it readably. Else draw it solid. */
export function useGlass(): boolean {
  const on = useSyncExternalStore(
    glassPreference.subscribe,
    glassPreference.get,
    glassPreference.get,
  );
  const [wantsSolid, setWantsSolid] = useState(false);
  useEffect(() => {
    if (!on || !CAN_BLUR) return;
    let gone = false;
    const read =
      Platform.OS === "android"
        ? AccessibilityInfo.isHighTextContrastEnabled?.()
        : AccessibilityInfo.isReduceTransparencyEnabled?.();
    void read
      ?.then((value) => {
        if (!gone) setWantsSolid(value);
      })
      .catch(() => undefined);
    const change = AccessibilityInfo.addEventListener(
      Platform.OS === "android" ? "highTextContrastChanged" : "reduceTransparencyChanged",
      setWantsSolid,
    );
    return () => {
      gone = true;
      change?.remove();
    };
  }, [on]);
  return on && CAN_BLUR && !wantsSolid;
}
