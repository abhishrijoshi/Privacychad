import { Trans, useLingui } from "@lingui/react/macro";
import type { ColorTheme } from "@rakazo/ui-tokens/themes";
import { COLOR_THEMES, colorThemeSwatches, isColorTheme } from "@rakazo/ui-tokens/themes";
import { ToggleGroup, ToggleGroupItem } from "@rakazo/ui-web";
import { useId } from "react";
import { SettingsRow } from "../../components/settings/SettingsRows";
import { uiColorThemePreference } from "../../lib/preferences/ui-color-theme";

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

/** A theme's light and dark looks, split on the diagonal, with its accent as a dot. */
function ThemeSwatch({ theme }: { theme: ColorTheme }) {
  const { light, dark } = colorThemeSwatches[theme];
  return (
    <svg
      width={40}
      height={40}
      viewBox="0 0 40 40"
      aria-hidden="true"
      className="size-8 rounded-[22%]"
    >
      <rect width={40} height={40} fill={light.page} />
      <path d="M40 0 L40 40 L0 40 Z" fill={dark.page} />
      <rect x={7} y={8} width={16} height={4} rx={2} fill={light.ink} />
      <rect x={17} y={28} width={16} height={4} rx={2} fill={dark.ink} />
      <circle cx={30} cy={11} r={4} fill={light.accent} />
      <rect
        width={39}
        height={39}
        x={0.5}
        y={0.5}
        rx={8.5}
        fill="none"
        stroke={light.ink}
        strokeOpacity={0.12}
      />
    </svg>
  );
}

export function ColorThemePicker() {
  const labelId = useId();
  const labels = useColorThemeLabels();
  const value = uiColorThemePreference.use();

  return (
    <SettingsRow
      label={
        <span id={labelId}>
          <Trans>Theme</Trans>
        </span>
      }
      description={labels[value]}
      control={
        <ToggleGroup
          aria-labelledby={labelId}
          data-testid="ui-color-theme-select"
          value={[value]}
          onValueChange={([next]) => {
            if (isColorTheme(next)) uiColorThemePreference.set(next);
          }}
          spacing={1}
          className="grid grid-cols-6"
        >
          {COLOR_THEMES.map((theme) => (
            <ToggleGroupItem
              key={theme}
              value={theme}
              aria-label={labels[theme]}
              title={labels[theme]}
              data-testid={`ui-color-theme-${theme}`}
              className="h-auto rounded-xl p-0.5 aria-pressed:bg-transparent aria-pressed:ring-2 aria-pressed:ring-foreground"
            >
              <ThemeSwatch theme={theme} />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      }
    />
  );
}
