import { tokensForAppearance } from "@rakazo/ui-tokens";
import type { HomePalette } from "@rakazo/ui-tokens/home-palette";
import { homePalette, onGlass } from "@rakazo/ui-tokens/home-palette";
import { themedTokens } from "@rakazo/ui-tokens/themes";
import type { CSSProperties } from "react";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { readSystemAppearance, uiAppearancePreference } from "../lib/preferences/ui-appearance";
import { uiColorThemePreference } from "../lib/preferences/ui-color-theme";
import { uiDesignPreference, uiGlassPreference } from "../lib/preferences/ui-design";

const systemScheme = "(prefers-color-scheme: light)";
function subscribeSystem(listener: () => void) {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const media = window.matchMedia(systemScheme);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

/** Every colour the Today design draws with, for the chosen theme and light or dark. */
export function useHomePalette(): HomePalette {
  const theme = uiColorThemePreference.use();
  const preference = uiAppearancePreference.use();
  const system = useSyncExternalStore(
    subscribeSystem,
    readSystemAppearance,
    () => "light" as const,
  );
  const appearance = preference === "system" ? system : preference;
  const glass = uiGlassPreference.use();
  return useMemo(() => {
    const tokens = themedTokens(tokensForAppearance(appearance), theme, appearance);
    const palette = homePalette(tokens, theme, appearance);
    return glass ? onGlass(palette) : palette;
  }, [theme, appearance, glass]);
}

/** The palette as `--h-*` custom properties; `home.css` draws with nothing else. */
export function homeStyle(palette: HomePalette): CSSProperties {
  const entries: Record<string, string> = {};
  for (const [name, value] of Object.entries(palette)) {
    if (typeof value === "string") entries[`--h-${kebab(name)}`] = value;
  }
  palette.glows.forEach((color, index) => {
    entries[`--h-glow-${index + 1}`] = color;
  });
  for (const [name, value] of Object.entries(palette.glass)) entries[`--h-glass-${name}`] = value;
  return entries as CSSProperties;
}

const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/** Puts the palette, `data-design` and `data-glass` on the page root, so dialogs get them too. */
export function useApplyHomeLook(): void {
  const palette = useHomePalette();
  const design = uiDesignPreference.use();
  const glass = uiGlassPreference.use();
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.design = design;
    root.dataset.glass = design === "home" && glass ? "on" : "off";
    if (design !== "home") return;
    const vars = Object.entries(homeStyle(palette) as Record<string, string>);
    for (const [name, value] of vars) root.style.setProperty(name, value);
    return () => {
      for (const [name] of vars) root.style.removeProperty(name);
    };
  }, [palette, design, glass]);
}
