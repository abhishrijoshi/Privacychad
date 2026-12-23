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
import type { AppDesign } from "./design";
import { DEFAULT_LOOK, designPreference, designStorageKey, glassPreference } from "./design";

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
  await Promise.all([designPreference.load(), glassPreference.load()]);
  return loadDesignLook();
}

/** The theme and light or dark choice saved for the design in use. */
async function loadDesignLook(): Promise<AppearancePreference> {
  const fallback = designPreference.get() === "home" ? DEFAULT_LOOK.appearance : "system";
  await loadColorTheme();
  try {
    const stored = await SecureStore.getItemAsync(designStorageKey(UI_APPEARANCE_STORAGE_KEY));
    memoryPreference = stored === null ? fallback : normalizeAppearancePreference(stored);
  } catch {
    memoryPreference = memoryPreference ?? fallback;
  }
  applyNativeColorScheme(memoryPreference);
  notify();
  return memoryPreference;
}

/** Switches between the new design and the old one; each comes back looking as it was left. */
export async function setDesign(design: AppDesign): Promise<void> {
  if (design === designPreference.get()) return;
  // The look is read before the design changes on screen, so neither shows in the other's colours.
  const saving = designPreference.set(design);
  memoryPreference = null;
  await loadDesignLook();
  await saving;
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
  const fallback = designPreference.get() === "home" ? DEFAULT_LOOK.theme : "default";
  try {
    const stored = await SecureStore.getItemAsync(designStorageKey(UI_COLOR_THEME_STORAGE_KEY));
    setCachedColorTheme(stored === null ? fallback : normalizeColorTheme(stored));
  } catch {
    // SecureStore is unavailable: show the design's own theme.
    setCachedColorTheme(fallback);
  }
  return getCachedColorTheme();
}

export async function setColorTheme(theme: ColorTheme): Promise<ColorTheme> {
  setCachedColorTheme(theme);
  const generation = ++themeWriteGeneration;
  const key = designStorageKey(UI_COLOR_THEME_STORAGE_KEY);
  try {
    await SecureStore.setItemAsync(key, theme);
  } catch {
    return theme;
  }
  // A later pick saved while this write was in flight wins.
  if (generation !== themeWriteGeneration && key === designStorageKey(UI_COLOR_THEME_STORAGE_KEY)) {
    await bestEffort(
      "save the newer colour theme",
      SecureStore.setItemAsync(key, getCachedColorTheme()),
    );
  }
  return theme;
}

/** Appearance, colour theme and design changes alike. */
export function subscribeAppearance(listener: () => void): () => void {
  listeners.add(listener);
  const stops = [subscribeColorTheme(listener), designPreference.subscribe(listener)];
  return () => {
    listeners.delete(listener);
    for (const stop of stops) stop();
  };
}

function notify() {
  for (const listener of listeners) listener();
}

async function persistAppearancePreference(
  preference: AppearancePreference,
  generation: number,
): Promise<void> {
  const key = designStorageKey(UI_APPEARANCE_STORAGE_KEY);
  try {
    await SecureStore.setItemAsync(key, preference);
  } catch {
    // Keep the in-memory preference when SecureStore is unavailable.
    return;
  }
  if (generation === writeGeneration || key !== designStorageKey(UI_APPEARANCE_STORAGE_KEY)) return;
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
