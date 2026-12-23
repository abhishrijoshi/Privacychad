import { Trans, useLingui } from "@lingui/react/macro";
import { tokensForAppearance } from "@rakazo/ui-tokens";
import type { HomePalette } from "@rakazo/ui-tokens/home-palette";
import { homePalette } from "@rakazo/ui-tokens/home-palette";
import { themedTokens } from "@rakazo/ui-tokens/themes";
import { ToggleGroup, ToggleGroupItem } from "@rakazo/ui-web";
import { useId, useMemo } from "react";
import { SettingsRow, SettingsSwitchRow } from "../../components/settings/SettingsRows";
import { uiAppearancePreference } from "../../lib/preferences/ui-appearance";
import { uiColorThemePreference } from "../../lib/preferences/ui-color-theme";
import type { ReadyLook } from "../../lib/preferences/ui-design";
import {
  homeDesignAvailable,
  READY_LOOKS,
  readyLook,
  uiDesignPreference,
  uiGlassPreference,
} from "../../lib/preferences/ui-design";
import { AppearancePicker } from "./AppearancePicker";
import { ColorThemePicker } from "./ColorThemePicker";

/** How the app looks, as rows of a settings group: ready-made looks, theme, glass and design. */
export function LookSettings() {
  const { t } = useLingui();
  const design = uiDesignPreference.use();
  const glass = uiGlassPreference.use();
  const appearance = (
    <SettingsRow label={<Trans>Appearance</Trans>} control={<AppearancePicker />} />
  );

  if (design === "classic") {
    return (
      <>
        {appearance}
        <ColorThemePicker />
        {homeDesignAvailable() ? (
          <SettingsSwitchRow
            label={t`Try the new look`}
            data-testid="ui-design-switch"
            checked={false}
            onCheckedChange={() => uiDesignPreference.set("home")}
          />
        ) : null}
      </>
    );
  }
  return (
    <>
      <LookPicker />
      <ColorThemePicker />
      {appearance}
      <SettingsSwitchRow
        label={t`Glass`}
        description={t`See-through bars and panels`}
        data-testid="ui-glass-switch"
        checked={glass}
        onCheckedChange={uiGlassPreference.set}
      />
      <SettingsSwitchRow
        label={t`Use the old look`}
        description={t`Go back to how the app was`}
        data-testid="ui-design-switch"
        checked={false}
        onCheckedChange={() => uiDesignPreference.set("classic")}
      />
    </>
  );
}

/** The two ready-made looks. One is pressed while theme, light or dark and glass all match it. */
function LookPicker() {
  const { t } = useLingui();
  const labelId = useId();
  const chosen = readyLook(
    uiColorThemePreference.use(),
    uiAppearancePreference.use(),
    uiGlassPreference.use(),
  );
  const looks: { look: ReadyLook; label: string }[] = [
    { look: "green", label: t`Green` },
    { look: "blackGlass", label: t`Black glass green` },
  ];
  return (
    <SettingsRow
      label={
        <span id={labelId}>
          <Trans>Looks</Trans>
        </span>
      }
    >
      <ToggleGroup
        aria-labelledby={labelId}
        data-testid="ui-look-select"
        value={chosen ? [chosen] : []}
        onValueChange={([next]) => {
          const look = looks.find((item) => item.look === next);
          if (!look) return;
          const parts = READY_LOOKS[look.look];
          uiColorThemePreference.set(parts.theme);
          uiAppearancePreference.set(parts.appearance);
          uiGlassPreference.set(parts.glass);
        }}
        spacing={3}
        className="mb-1 grid w-full max-w-sm grid-cols-2 items-start"
      >
        {looks.map(({ look, label }) => (
          <ToggleGroupItem
            key={look}
            value={look}
            data-testid={`ui-look-${look}`}
            className="group/look flex h-auto min-w-0 flex-col gap-2 whitespace-normal rounded-xl p-0.5 hover:bg-transparent aria-pressed:bg-transparent"
          >
            <span className="block w-full overflow-hidden rounded-xl group-aria-pressed/look:ring-2 group-aria-pressed/look:ring-ring group-aria-pressed/look:ring-offset-2 group-aria-pressed/look:ring-offset-background">
              <LookPreview look={look} />
            </span>
            <span className="px-1 pb-1 text-center text-body-sm font-normal group-aria-pressed/look:font-medium">
              {label}
            </span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </SettingsRow>
  );
}

/** A small Today page in the look's own colours. */
function LookPreview({ look }: { look: ReadyLook }) {
  const { theme, appearance, glass } = READY_LOOKS[look];
  const id = useId();
  const palette = useMemo(
    () =>
      homePalette(
        themedTokens(tokensForAppearance(appearance), theme, appearance),
        theme,
        appearance,
      ),
    [theme, appearance],
  );
  return (
    <svg viewBox="0 0 160 104" aria-hidden="true" className="block size-auto w-full">
      <rect width={160} height={104} fill={palette.page} />
      {glass ? <Glows id={id} glows={palette.glows} /> : null}
      <rect
        width={40}
        height={104}
        fill={glass ? palette.glass.bar : palette.quiet}
        fillOpacity={glass ? undefined : 0.6}
      />
      <rect x={7} y={10} width={26} height={9} rx={4.5} fill={palette.strong} />
      <rect x={7} y={28} width={22} height={3.5} rx={1.75} fill={palette.ink} />
      <rect x={7} y={38} width={18} height={3.5} rx={1.75} fill={palette.soft} />
      <rect x={7} y={48} width={21} height={3.5} rx={1.75} fill={palette.soft} />
      <rect x={50} y={11} width={46} height={6} rx={3} fill={palette.ink} />
      <rect x={50} y={27} width={100} height={27} rx={8} fill={palette.hero} />
      <rect x={58} y={35} width={34} height={4} rx={2} fill={palette.heroInk} />
      <rect x={58} y={43} width={22} height={3} rx={1.5} fill={palette.heroSoft} />
      <rect x={121} y={34} width={22} height={12} rx={6} fill={palette.heroButton} />
      <rect x={50} y={60} width={100} height={33} rx={8} fill={palette.card} />
      <rect x={58} y={68} width={44} height={3.5} rx={1.75} fill={palette.ink} />
      <rect x={58} y={75} width={26} height={3} rx={1.5} fill={palette.soft} />
      <rect x={58} y={84} width={36} height={3} rx={1.5} fill={palette.done} />
      {/* A hairline, so a look still has an edge on a page of its own colour. */}
      <rect
        x={0.5}
        y={0.5}
        width={159}
        height={103}
        rx={10}
        fill="none"
        stroke={palette.ink}
        strokeOpacity={0.16}
      />
    </svg>
  );
}

function Glows({ id, glows }: { id: string; glows: HomePalette["glows"] }) {
  const lights = [
    { cx: 162, cy: 12 },
    { cx: 2, cy: 92 },
    { cx: 146, cy: 104 },
  ];
  return (
    <>
      <defs>
        {glows.map((color, index) => (
          <radialGradient key={color} id={`${id}-${index}`}>
            <stop offset="0" stopColor={color} />
            <stop offset="1" stopColor={color} stopOpacity={0} />
          </radialGradient>
        ))}
      </defs>
      {lights.map((light, index) => (
        <circle key={light.cx} {...light} r={56} fill={`url(#${id}-${index})`} />
      ))}
    </>
  );
}
