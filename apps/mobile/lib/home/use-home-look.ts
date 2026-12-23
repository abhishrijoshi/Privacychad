import { bestEffort } from "@rakazo/logging/best-effort";
import type { HomePalette } from "@rakazo/ui-tokens/home-palette";
import { homePalette, onGlass } from "@rakazo/ui-tokens/home-palette";
import { useMemo, useSyncExternalStore } from "react";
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

let wantsSolid = false;
let watching = false;
const solidListeners = new Set<() => void>();

function setWantsSolid(value: boolean) {
  if (value === wantsSolid) return;
  wantsSolid = value;
  for (const listener of solidListeners) listener();
}

/** The system's own wish for solid surfaces, read once and followed for as long as the app runs. */
function subscribeWantsSolid(listener: () => void) {
  solidListeners.add(listener);
  if (!watching && GLASS_AVAILABLE) {
    watching = true;
    const android = Platform.OS === "android";
    AccessibilityInfo.addEventListener(
      android ? "highTextContrastChanged" : "reduceTransparencyChanged",
      setWantsSolid,
    );
    void bestEffort(
      "read whether the system wants solid surfaces",
      Promise.resolve(
        android
          ? AccessibilityInfo.isHighTextContrastEnabled?.()
          : AccessibilityInfo.isReduceTransparencyEnabled?.(),
      ).then((value) => setWantsSolid(value ?? false)),
    );
  }
  return () => {
    solidListeners.delete(listener);
  };
}

/** True when the person turned glass on and this phone can draw it readably. Else draw it solid. */
export function useGlass(): boolean {
  const on = useSyncExternalStore(
    glassPreference.subscribe,
    glassPreference.get,
    glassPreference.get,
  );
  const solid = useSyncExternalStore(
    subscribeWantsSolid,
    () => wantsSolid,
    () => wantsSolid,
  );
  return on && GLASS_AVAILABLE && !solid;
}
