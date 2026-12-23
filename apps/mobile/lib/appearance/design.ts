import type { ColorTheme } from "@rakazo/ui-tokens/themes";
import { Platform } from "react-native";
import { createDevicePreference } from "../preferences/device-preference";
import type { AppearancePreference } from "./appearance";

/** `home` opens on Today with tasks first; `classic` is the chat list the app had before it. */
export type AppDesign = "home" | "classic";

/** What someone sees who has never picked a look. Change it here to change it for everyone. */
export const DEFAULT_LOOK = {
  design: "home",
  theme: "green",
  appearance: "light",
  glass: false,
} as const satisfies {
  design: AppDesign;
  theme: ColorTheme;
  appearance: AppearancePreference;
  glass: boolean;
};

/** The ready-made looks offered above the themes; each sets theme, light or dark and glass. */
export const READY_LOOKS = {
  green: { theme: "green", appearance: "light", glass: false },
  blackGlass: { theme: "green", appearance: "dark", glass: true },
} as const satisfies Record<
  string,
  { theme: ColorTheme; appearance: AppearancePreference; glass: boolean }
>;

export type ReadyLook = keyof typeof READY_LOOKS;

/** The ready-made look that theme, light or dark and glass make up together, or null. */
export function readyLook(
  theme: ColorTheme,
  appearance: AppearancePreference,
  glass: boolean,
): ReadyLook | null {
  const names = Object.keys(READY_LOOKS) as ReadyLook[];
  return (
    names.find((name) => {
      const look = READY_LOOKS[name];
      return look.theme === theme && look.appearance === appearance && look.glass === glass;
    }) ?? null
  );
}

/** iOS keeps the classic design until the new one is built for it. */
export const HOME_DESIGN_AVAILABLE = Platform.OS !== "ios";

/** Android draws a live blur from version 12 (API 31). */
export const GLASS_AVAILABLE = Platform.OS !== "android" || Number(Platform.Version) >= 31;

export const designPreference = createDevicePreference<AppDesign>({
  key: "rakazo.uiDesign",
  parse: (raw) =>
    HOME_DESIGN_AVAILABLE
      ? raw === "classic" || raw === "home"
        ? raw
        : DEFAULT_LOOK.design
      : "classic",
  serialize: (value) => value,
});

/** See-through bars and sheets in the home design, with any theme. */
export const glassPreference = createDevicePreference<boolean>({
  key: "rakazo.uiGlass",
  parse: (raw) => (raw === null ? DEFAULT_LOOK.glass : raw === "on"),
  serialize: (value) => (value ? "on" : "off"),
});

/**
 * Each design keeps its own theme and light or dark choice, so going back to the old design brings
 * back exactly how it looked, and coming forward again does too.
 */
export function designStorageKey(key: string, design = designPreference.get()): string {
  return design === "classic" ? key : `${key}.${design}`;
}
