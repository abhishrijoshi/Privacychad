import { useLingui } from "@lingui/react/macro";
import type { ColorTheme } from "@rakazo/ui-tokens/themes";
import { COLOR_THEMES, colorThemeSwatches } from "@rakazo/ui-tokens/themes";
import { useSyncExternalStore } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SettingsGroup, SettingsRow } from "../../components/settings/settings-group";
import { Checkmark } from "../../components/ui/row-accessories";
import { setColorTheme } from "../../lib/appearance/appearance";
import { getCachedColorTheme, subscribeColorTheme } from "../../lib/appearance/color-theme";
import { useColorThemeLabels } from "../../lib/appearance/theme-labels";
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

export default function Theme() {
  const sideInsets = useSideInsets();
  const { t } = useLingui();
  const styles = useThemedStyles(createStyles);
  const labels = useColorThemeLabels();
  const current = useSyncExternalStore(subscribeColorTheme, getCachedColorTheme);

  return (
    <ScrollView
      style={[styles.screen, sideInsets]}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
    >
      <SettingsGroup accessibilityLabel={t`Theme`}>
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
    </ScrollView>
  );
}

function createStyles() {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: native.groupedPage },
    content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 },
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
