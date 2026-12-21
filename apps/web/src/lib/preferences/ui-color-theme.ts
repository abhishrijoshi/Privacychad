import type { ColorTheme } from "@rakazo/ui-tokens/themes";
import { normalizeColorTheme, UI_COLOR_THEME_STORAGE_KEY } from "@rakazo/ui-tokens/themes";
import { createStoredPreference } from "./stored-preference";
import { applyResolvedAppearance } from "./ui-appearance";

export type { ColorTheme };

/** The colour theme, kept on this device only, beside System/Light/Dark. */
export const uiColorThemePreference = createStoredPreference({
  key: UI_COLOR_THEME_STORAGE_KEY,
  parse: normalizeColorTheme,
  serialize: (theme) => theme,
});

uiColorThemePreference.subscribe(() => applyColorTheme());

export function applyColorTheme(
  theme: ColorTheme = uiColorThemePreference.get(),
  root: HTMLElement | null = typeof document !== "undefined" ? document.documentElement : null,
): ColorTheme {
  if (!root) return theme;
  root.dataset.colorTheme = theme;
  // Refresh the browser chrome colour from the newly applied background.
  applyResolvedAppearance(root.dataset.theme === "light" ? "light" : "dark", root);
  return theme;
}
