import { useLingui } from "@lingui/react/macro";
import type { ColorTheme } from "@rakazo/ui-tokens/themes";
import { COLOR_THEMES, colorThemeSwatches } from "@rakazo/ui-tokens/themes";
import { useSyncExternalStore } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { NativeSegmentedControl } from "../../components/native/native-segmented-control";
import { LookCard } from "../../components/settings/look-card";
import {
  SettingsGroup,
  SettingsLabel,
  SettingsRow,
  SettingsSwitch,
} from "../../components/settings/settings-group";
import { Checkmark } from "../../components/ui/row-accessories";
import {
  getCachedAppearancePreference,
  setAppearancePreference,
  setColorTheme,
  setDesign,
  setLook,
} from "../../lib/appearance/appearance";
import { getCachedColorTheme, subscribeColorTheme } from "../../lib/appearance/color-theme";
import type { ReadyLook } from "../../lib/appearance/design";
import {
  GLASS_AVAILABLE,
  glassPreference,
  HOME_DESIGN_AVAILABLE,
  READY_LOOKS,
} from "../../lib/appearance/design";
import { useColorThemeLabels } from "../../lib/appearance/theme-labels";
import { useAppDesign } from "../../lib/home/use-home-look";
import { useSideInsets } from "../../lib/layout/side-insets";
import { native, useThemedStyles } from "../../lib/native/native";

/** A theme's light and dark page colours side by side, with its accent between them. */
function ThemeSwatch({ theme }: { theme: ColorTheme }) {
  const styles = useThemedStyles(createStyles);
  const { light, dark } = colorThemeSwatches[theme];
  return (
    <View style={styles.swatch}>
      <View style={[styles.half, { backgroundColor: light.page }]} />
      <View style={[styles.half, { backgroundColor: dark.page }]} />
      <View style={[styles.dot, { backgroundColor: light.accent }]} />
    </View>
  );
}

function useGlassOn(): boolean {
  return useSyncExternalStore(glassPreference.subscribe, glassPreference.get, glassPreference.get);
}

/** The two ready-made looks. One shows as chosen while theme, light or dark and glass all match. */
function Looks() {
  const { t } = useLingui();
  const styles = useThemedStyles(createStyles);
  const glass = useGlassOn();
  const theme = getCachedColorTheme();
  const appearance = getCachedAppearancePreference();
  const looks: { look: ReadyLook; label: string }[] = [
    { look: "green", label: t`Green` },
    { look: "blackGlass", label: t`Black glass green` },
  ];
  return (
    <View accessibilityLabel={t`Looks`} style={styles.section}>
      <SettingsLabel>{t`Looks`}</SettingsLabel>
      <View style={styles.looks}>
        {looks.map(({ look, label }) => {
          const parts = READY_LOOKS[look];
          const chosen =
            parts.theme === theme && parts.appearance === appearance && parts.glass === glass;
          return (
            <LookCard
              key={look}
              look={look}
              label={label}
              chosen={chosen}
              onPress={() => {
                if (!chosen) void setLook(parts);
              }}
            />
          );
        })}
      </View>
    </View>
  );
}

function Themes({ label }: { label?: string }) {
  const { t } = useLingui();
  const labels = useColorThemeLabels();
  const current = useSyncExternalStore(subscribeColorTheme, getCachedColorTheme);
  return (
    <SettingsGroup label={label} accessibilityLabel={t`Theme`}>
      {COLOR_THEMES.map((theme) => {
        const selected = theme === current;
        return (
          <SettingsRow
            key={theme}
            accessibilityRole="button"
            accessibilityLabel={labels[theme]}
            accessibilityState={{ selected }}
            onPress={() => {
              if (!selected) void setColorTheme(theme);
            }}
            leading={<ThemeSwatch theme={theme} />}
            title={labels[theme]}
            trailing={selected ? <Checkmark /> : null}
          />
        );
      })}
    </SettingsGroup>
  );
}

function GlassRow() {
  const { t } = useLingui();
  const on = useGlassOn();
  if (!GLASS_AVAILABLE)
    return <SettingsRow accessible title={t`Glass`} detail={t`Needs Android 12 or newer`} />;
  return (
    <SettingsSwitch
      label={t`Glass`}
      detail={t`See-through bars and panels`}
      value={on}
      onChange={(value) => void glassPreference.set(value)}
    />
  );
}

export default function Theme() {
  const sideInsets = useSideInsets();
  const { t } = useLingui();
  const styles = useThemedStyles(createStyles);
  const home = useAppDesign() === "home";

  return (
    <ScrollView
      style={[styles.screen, sideInsets]}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
    >
      {home ? <Looks /> : null}
      <Themes label={home ? t`Theme` : undefined} />
      {home ? (
        <>
          <View accessibilityLabel={t`Appearance`} style={styles.section}>
            <SettingsLabel>{t`Appearance`}</SettingsLabel>
            <NativeSegmentedControl
              accessibilityLabel={t`Appearance`}
              onChange={(value) => void setAppearancePreference(value)}
              options={[
                { value: "system", label: t`System` },
                { value: "light", label: t`Light` },
                { value: "dark", label: t`Dark` },
              ]}
              value={getCachedAppearancePreference()}
            />
          </View>
          <SettingsGroup>
            <GlassRow />
          </SettingsGroup>
        </>
      ) : null}
      {HOME_DESIGN_AVAILABLE ? (
        <SettingsGroup>
          {home ? (
            <SettingsRow
              title={t`Use the old look`}
              detail={t`Go back to how the app was`}
              onPress={() => void setDesign("classic")}
            />
          ) : (
            <SettingsRow title={t`Try the new look`} onPress={() => void setDesign("home")} />
          )}
        </SettingsGroup>
      ) : null}
    </ScrollView>
  );
}

function createStyles() {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: native.groupedPage },
    content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32, gap: 28 },
    section: { gap: 7 },
    looks: { flexDirection: "row", gap: 12 },
    swatch: {
      width: 28,
      height: 28,
      borderRadius: 8,
      overflow: "hidden",
      flexDirection: "row",
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: native.separator,
    },
    half: { flex: 1 },
    dot: {
      position: "absolute",
      width: 10,
      height: 10,
      borderRadius: 5,
      top: 9,
      left: 9,
    },
  });
}
