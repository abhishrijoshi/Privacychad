import type { HomePalette } from "@rakazo/ui-tokens/home-palette";
import { homePalette, onGlass } from "@rakazo/ui-tokens/home-palette";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Platform } from "react-native";
import { getCachedColorTheme, tokensForTheme } from "../appearance/appearance";
import type { AppDesign } from "../appearance/design";
import { designPreference, GLASS_AVAILABLE, glassPreference } from "../appearance/design";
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
  const glass = useGlass();
  return useMemo(() => {
    const palette = homePalette(tokensForTheme(appearance, theme), theme, appearance);
    return glass ? onGlass(palette) : palette;
  }, [appearance, theme, glass]);
}

/** True when the person turned glass on and this phone can draw it readably. Else draw it solid. */
export function useGlass(): boolean {
  const on = useSyncExternalStore(
    glassPreference.subscribe,
    glassPreference.get,
    glassPreference.get,
  );
  const [wantsSolid, setWantsSolid] = useState(false);
  useEffect(() => {
    if (!on || !GLASS_AVAILABLE) return;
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
  return on && GLASS_AVAILABLE && !wantsSolid;
}
