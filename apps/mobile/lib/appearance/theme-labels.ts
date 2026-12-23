import { useLingui } from "@lingui/react/macro";
import type { ColorTheme } from "@rakazo/ui-tokens/themes";

export function useColorThemeLabels(): Record<ColorTheme, string> {
  const { t } = useLingui();
  return {
    default: t`Default`,
    green: t`Green`,
    midnight: t`Midnight`,
    paper: t`Paper`,
    contrast: t`High contrast`,
    forest: t`Forest`,
  };
}
