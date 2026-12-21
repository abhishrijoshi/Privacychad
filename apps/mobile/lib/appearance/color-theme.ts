import type { ColorTokens, ResolvedAppearance } from "@rakazo/ui-tokens";
import { tokensForAppearance } from "@rakazo/ui-tokens";
import type { ColorTheme } from "@rakazo/ui-tokens/themes";
import { themedTokens } from "@rakazo/ui-tokens/themes";

export type { ColorTheme };

// The theme in memory. `appearance.ts` loads and saves it; this file stays free of native
// modules so any surface can read the themed palette.
let current: ColorTheme = "default";
const listeners = new Set<() => void>();

export function getCachedColorTheme(): ColorTheme {
  return current;
}

export function setCachedColorTheme(theme: ColorTheme): void {
  if (theme === current) return;
  current = theme;
  for (const listener of listeners) listener();
}

export function subscribeColorTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The palette for an appearance in the chosen colour theme. */
export function tokensForTheme(
  appearance: ResolvedAppearance,
  theme: ColorTheme = current,
): ColorTokens {
  return themedTokens(tokensForAppearance(appearance), theme, appearance);
}
