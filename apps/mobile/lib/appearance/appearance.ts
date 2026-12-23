import { bestEffort } from "@rakazo/logging/best-effort";
import type { AppearancePreference, ResolvedAppearance } from "@rakazo/ui-tokens";
import {
  normalizeAppearancePreference,
  resolveAppearance,
  tokensForAppearance,
  UI_APPEARANCE_STORAGE_KEY,
} from "@rakazo/ui-tokens";
import type { ColorTheme } from "@rakazo/ui-tokens/themes";
import { normalizeColorTheme, UI_COLOR_THEME_STORAGE_KEY } from "@rakazo/ui-tokens/themes";
import * as SecureStore from "expo-secure-store";
import type { ColorSchemeName } from "react-native";
import { Appearance } from "react-native";
import {
  getCachedColorTheme,
  setCachedColorTheme,
  subscribeColorTheme,
  tokensForTheme,
} from "./color-theme";

export type { AppearancePreference, ColorTheme, ResolvedAppearance };
export { getCachedColorTheme, tokensForTheme };

let memoryPreference: AppearancePreference | null = null;
let themeWriteGeneration = 0;
let writeGeneration = 0;
const listeners = new Set<() => void>();

function systemAppearance(scheme?: ColorSchemeName | null): ResolvedAppearance {
  return (scheme ?? Appearance.getColorScheme()) === "light" ? "light" : "dark";
}

export function getCachedAppearancePreference(): AppearancePreference {
  return memoryPreference ?? "system";
}

export async function loadAppearancePreference(): Promise<AppearancePreference> {
  await loadColorTheme();
  try {
    const stored = await SecureStore.getItemAsync(UI_APPEARANCE_STORAGE_KEY);
    memoryPreference = normalizeAppearancePreference(stored);
  } catch {
    memoryPreference = memoryPreference ?? "system";
  }
  applyNativeColorScheme(memoryPreference);
  notify();
  return memoryPreference;
}

export async function setAppearancePreference(
  preference: AppearancePreference,
): Promise<AppearancePreference> {
  memoryPreference = preference;
  const generation = ++writeGeneration;
  applyNativeColorScheme(preference);
  notify();
  await persistAppearancePreference(preference, generation);
  return preference;
}

export function resolveMobileAppearance(
  preference: AppearancePreference = getCachedAppearancePreference(),
  scheme?: ColorSchemeName | null,
): ResolvedAppearance {
  return resolveAppearance(preference, systemAppearance(scheme));
}

export function mobileTokens(
  preference: AppearancePreference = getCachedAppearancePreference(),
  scheme?: ColorSchemeName | null,
) {
  return tokensForTheme(resolveMobileAppearance(preference, scheme));
}

/** Reads the colour theme saved on this device; nothing about it leaves the phone. */
export async function loadColorTheme(): Promise<ColorTheme> {
  try {
    setCachedColorTheme(
      normalizeColorTheme(await SecureStore.getItemAsync(UI_COLOR_THEME_STORAGE_KEY)),
    );
  } catch {
    // Keep the in-memory theme when SecureStore is unavailable.
  }
  return getCachedColorTheme();
}

export async function setColorTheme(theme: ColorTheme): Promise<ColorTheme> {
  setCachedColorTheme(theme);
  const generation = ++themeWriteGeneration;
  try {
    await SecureStore.setItemAsync(UI_COLOR_THEME_STORAGE_KEY, theme);
  } catch {
    return theme;
  }
  // A later pick saved while this write was in flight wins.
  if (generation !== themeWriteGeneration) {
    await bestEffort(
      "save the newer colour theme",
      SecureStore.setItemAsync(UI_COLOR_THEME_STORAGE_KEY, getCachedColorTheme()),
    );
  }
  return theme;
}

/** Appearance and colour theme changes alike. */
export function subscribeAppearance(listener: () => void): () => void {
  listeners.add(listener);
  const stopTheme = subscribeColorTheme(listener);
  return () => {
    listeners.delete(listener);
    stopTheme();
  };
}

function notify() {
  for (const listener of listeners) listener();
}

async function persistAppearancePreference(
  preference: AppearancePreference,
  generation: number,
): Promise<void> {
  try {
    await SecureStore.setItemAsync(UI_APPEARANCE_STORAGE_KEY, preference);
  } catch {
    // Keep the in-memory preference when SecureStore is unavailable.
    return;
  }
  if (generation === writeGeneration) return;
  const latest = memoryPreference;
  if (latest === null) return;
  await persistAppearancePreference(latest, writeGeneration);
}

// Native surfaces (alerts, action sheets, the keyboard, iOS platform colors) follow the
// window's scheme, so an explicit app choice overrides it and System hands it back to the OS.
function applyNativeColorScheme(preference: AppearancePreference) {
  Appearance.setColorScheme(preference === "system" ? "unspecified" : preference);
}

Appearance.addChangeListener(() => {
  if (getCachedAppearancePreference() === "system") notify();
});
