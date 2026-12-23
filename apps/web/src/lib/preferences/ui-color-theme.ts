import type { ColorTheme } from "@rakazo/ui-tokens/themes";
import { isColorTheme, UI_COLOR_THEME_STORAGE_KEY } from "@rakazo/ui-tokens/themes";
import { createDesignPreference } from "./design-preference";
import { applyResolvedAppearance } from "./ui-appearance";
import { DEFAULT_LOOK } from "./ui-design";

export type { ColorTheme };

/** The colour theme, kept on this device only, beside System/Light/Dark. */
export const uiColorThemePreference = createDesignPreference<ColorTheme>({
  key: UI_COLOR_THEME_STORAGE_KEY,
  parse: (raw, design) =>
    isColorTheme(raw) ? raw : design === "home" ? DEFAULT_LOOK.theme : "default",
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
