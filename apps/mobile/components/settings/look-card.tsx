import type { HomePalette } from "@rakazo/ui-tokens/home-palette";
import { homePalette } from "@rakazo/ui-tokens/home-palette";
import { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { tokensForTheme } from "../../lib/appearance/color-theme";
import type { ReadyLook } from "../../lib/appearance/design";
import { READY_LOOKS } from "../../lib/appearance/design";
import { native, useThemedStyles } from "../../lib/native/native";
import { Checkmark } from "../ui/row-accessories";

/** One ready-made look: a small Today drawn in its own colours, with its name under it. */
export function LookCard({
  look,
  label,
  chosen,
  onPress,
}: {
  look: ReadyLook;
  label: string;
  chosen: boolean;
  onPress: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  const { theme, appearance, glass } = READY_LOOKS[look];
  const palette = useMemo(
    () => homePalette(tokensForTheme(appearance, theme), theme, appearance),
    [theme, appearance],
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: chosen }}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={[styles.frame, chosen && styles.chosen]}>
        <View style={styles.clip}>
          <LookPreview palette={palette} glass={glass} />
        </View>
      </View>
      <View style={styles.name}>
        <Text style={styles.label}>{label}</Text>
        {chosen ? <Checkmark /> : null}
      </View>
    </Pressable>
  );
}

function LookPreview({ palette, glass }: { palette: HomePalette; glass: boolean }) {
  const lights = [
    { cx: 164, cy: 22 },
    { cx: -4, cy: 88 },
    { cx: 118, cy: 122 },
  ];
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 160 120"
      preserveAspectRatio="xMidYMid slice"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Rect width={160} height={120} fill={palette.page} />
      {glass ? (
        <>
          <Defs>
            {palette.glows.map((color, index) => (
              <RadialGradient key={color} id={`look${index}`} cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={color.slice(0, 7)} stopOpacity={opacityOf(color)} />
                <Stop offset="1" stopColor={color.slice(0, 7)} stopOpacity={0} />
              </RadialGradient>
            ))}
          </Defs>
          {lights.map((light, index) => (
            <Circle key={light.cx} {...light} r={62} fill={`url(#look${index})`} />
          ))}
        </>
      ) : null}
      <Rect x={14} y={13} width={62} height={7} rx={3.5} fill={palette.ink} />
      <Rect x={14} y={25} width={42} height={4} rx={2} fill={palette.soft} />
      <Rect x={9} y={36} width={142} height={33} rx={10} fill={palette.hero} />
      <Rect x={18} y={45} width={48} height={5} rx={2.5} fill={palette.heroInk} />
      <Rect x={18} y={55} width={32} height={4} rx={2} fill={palette.heroSoft} />
      <Rect x={113} y={45} width={29} height={15} rx={7.5} fill={palette.heroButton} />
      <Rect x={9} y={74} width={142} height={24} rx={10} fill={palette.card} />
      <Rect x={18} y={81} width={56} height={4} rx={2} fill={palette.ink} />
      <Rect x={18} y={89} width={36} height={3} rx={1.5} fill={palette.done} />
      <Rect
        x={44}
        y={95}
        width={72}
        height={18}
        rx={9}
        fill={glass ? palette.glass.sheet : palette.card}
        stroke={glass ? palette.glass.shine : palette.line}
        strokeWidth={0.8}
      />
      <Circle cx={80} cy={104} r={6.5} fill={palette.strong} />
      <Circle cx={60} cy={104} r={2.5} fill={palette.ink} />
      <Circle cx={100} cy={104} r={2.5} fill={palette.soft} />
    </Svg>
  );
}

function opacityOf(color: string): number {
  return Number.parseInt(color.slice(7) || "FF", 16) / 255;
}

function createStyles() {
  return StyleSheet.create({
    card: { flex: 1, maxWidth: 240, gap: 8 },
    pressed: { opacity: 0.72 },
    // The ring keeps its room when it is not drawn, so choosing a look moves nothing.
    frame: { borderRadius: 20, borderWidth: 2, borderColor: "transparent", padding: 2 },
    chosen: { borderColor: native.label },
    clip: {
      aspectRatio: 4 / 3,
      borderRadius: 16,
      overflow: "hidden",
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: native.separator,
    },
    name: {
      minHeight: 24,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingHorizontal: 4,
    },
    label: { flexShrink: 1, color: native.label, fontSize: 15, textAlign: "center" },
  });
}
