import { bestEffort } from "@rakazo/logging/best-effort";
import type { AppearancePreference, ResolvedAppearance } from "@rakazo/ui-tokens";
import {
  normalizeAppearancePreference,
  resolveAppearance,
  UI_APPEARANCE_STORAGE_KEY,
} from "@rakazo/ui-tokens";
import type { ColorTheme } from "@rakazo/ui-tokens/themes";
import { isColorTheme, UI_COLOR_THEME_STORAGE_KEY } from "@rakazo/ui-tokens/themes";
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
import {
  DEFAULT_LOOK,
  designPreference,
  designStorageKey,
  glassPreference,
  HOME_DESIGN_AVAILABLE,
} from "./design";

export type { AppearancePreference, ColorTheme, ResolvedAppearance };
export { getCachedColorTheme, tokensForTheme };

type Look = { theme: ColorTheme; appearance: AppearancePreference };

/** The look on screen; null until one is read or picked. */
let current: Look | null = null;
/** How each design was left, so a switch back needs no read and survives storage that won't save. */
const left = new Map<AppDesign, Look>();
let designSwitch = 0;
let writes: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

function systemAppearance(scheme?: ColorSchemeName | null): ResolvedAppearance {
  return (scheme ?? Appearance.getColorScheme()) === "light" ? "light" : "dark";
}

export function getCachedAppearancePreference(): AppearancePreference {
  return current?.appearance ?? "system";
}

export async function loadAppearancePreference(): Promise<AppearancePreference> {
  await Promise.all([designPreference.load(), glassPreference.load()]);
  const before = current;
  const saved = await readLook(designPreference.get(), before);
  // Something picked while this read was in flight is newer than what it found.
  if (current === before) show(saved);
  return getCachedAppearancePreference();
}

function defaultLook(design: AppDesign): Look {
  return design === "home"
    ? { theme: DEFAULT_LOOK.theme, appearance: DEFAULT_LOOK.appearance }
    : { theme: "default", appearance: "system" };
}

/** The theme and light or dark choice saved for a design. What can't be read keeps `fallback`. */
async function readLook(design: AppDesign, fallback: Look | null): Promise<Look> {
  const unset = defaultLook(design);
  const [theme, appearance] = await Promise.all([
    readSaved(designStorageKey(UI_COLOR_THEME_STORAGE_KEY, design)),
    readSaved(designStorageKey(UI_APPEARANCE_STORAGE_KEY, design)),
  ]);
  return {
    theme: theme === undefined ? (fallback ?? unset).theme : readTheme(theme, unset),
    appearance:
      appearance === undefined ? (fallback ?? unset).appearance : readAppearance(appearance, unset),
  };
}

/** The saved text, null when nothing is saved, or undefined when storage can't be read. */
async function readSaved(key: string): Promise<string | null | undefined> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return undefined;
  }
}

function readTheme(raw: string | null, unset: Look): ColorTheme {
  return isColorTheme(raw) ? raw : unset.theme;
}

function readAppearance(raw: string | null, unset: Look): AppearancePreference {
  return raw === null ? unset.appearance : normalizeAppearancePreference(raw);
}

function show(look: Look): void {
  const changed = look.appearance !== getCachedAppearancePreference();
  current = look;
  applyNativeColorScheme(look.appearance);
  setCachedColorTheme(look.theme);
  if (changed) notify();
}

/** One write at a time, so the last pick is the one that stays saved. */
function save(key: string, value: string): Promise<unknown> {
  const saving = writes.then(() =>
    // A write that fails still leaves the pick in place until the app closes.
    bestEffort(`save ${key}`, SecureStore.setItemAsync(key, value)),
  );
  writes = saving;
  return saving;
}

/** Switches between the new design and the old one; each comes back looking as it was left. */
export async function setDesign(design: AppDesign): Promise<void> {
  if (!HOME_DESIGN_AVAILABLE) return;
  const attempt = ++designSwitch;
  if (design === designPreference.get()) return;
  // Read before anything changes on screen, so neither design shows in the other's colours.
  const next = left.get(design) ?? (await readLook(design, null));
  if (attempt !== designSwitch) return;
  if (current) left.set(designPreference.get(), current);
  show(next);
  await designPreference.set(design);
}

/** Sets theme, light or dark and glass together, as one of the ready-made looks. */
export async function setLook({ theme, appearance, glass }: Look & { glass: boolean }) {
  show({ theme, appearance });
  await Promise.all([
    save(designStorageKey(UI_COLOR_THEME_STORAGE_KEY), theme),
    save(designStorageKey(UI_APPEARANCE_STORAGE_KEY), appearance),
    glassPreference.set(glass),
  ]);
}

export async function setAppearancePreference(
  preference: AppearancePreference,
): Promise<AppearancePreference> {
  show({ theme: getCachedColorTheme(), appearance: preference });
  await save(designStorageKey(UI_APPEARANCE_STORAGE_KEY), preference);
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

export async function setColorTheme(theme: ColorTheme): Promise<ColorTheme> {
  show({ theme, appearance: getCachedAppearancePreference() });
  await save(designStorageKey(UI_COLOR_THEME_STORAGE_KEY), theme);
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

// Native surfaces (alerts, action sheets, the keyboard, iOS platform colors) follow the
// window's scheme, so an explicit app choice overrides it and System hands it back to the OS.
function applyNativeColorScheme(preference: AppearancePreference) {
  Appearance.setColorScheme(preference === "system" ? "unspecified" : preference);
}

Appearance.addChangeListener(() => {
  if (getCachedAppearancePreference() === "system") notify();
});
