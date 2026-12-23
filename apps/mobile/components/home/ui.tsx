import { useLingui } from "@lingui/react/macro";
import type { HomePalette } from "@rakazo/ui-tokens/home-palette";
import { BlurTargetView, BlurView } from "expo-blur";
import type { ComponentProps, ComponentRef, ReactNode, RefObject } from "react";
import { createContext, use, useEffect, useRef, useState } from "react";
import type { StyleProp, TextProps, TextStyle, ViewStyle } from "react-native";
import {
  ActivityIndicator,
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
  useAnimatedStyle,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, Ellipse, RadialGradient, Stop } from "react-native-svg";
import { useGlass, useHomePalette } from "../../lib/home/use-home-look";
import { hapticSelection } from "../../lib/native/haptics";
import { NativeSymbol } from "../native/native-symbol";

type SymbolName = Pick<ComponentProps<typeof NativeSymbol>, "ios" | "android">;

/** Sizes from the drawings. */
export const HOME_GUTTER = 22;
export const HOME_CARD_INSET = 14;

const BlurTarget = createContext<RefObject<ComponentRef<typeof View> | null> | null>(null);

/**
 * The page behind everything: its colour, the soft lights when glass is on, and what glass blurs.
 * `over` holds what floats (the bar, sheets); it must not sit inside the blurred content.
 */
export function HomeBackdrop({ children, over }: { children: ReactNode; over?: ReactNode }) {
  const palette = useHomePalette();
  const glass = useGlass();
  const target = useRef<ComponentRef<typeof View> | null>(null);
  return (
    <View style={[styles.fill, { backgroundColor: palette.page }]}>
      <BlurTargetView ref={target} style={[styles.fill, { backgroundColor: palette.page }]}>
        {glass ? <Glows palette={palette} /> : null}
        {children}
      </BlurTargetView>
      <BlurTarget value={target}>{over}</BlurTarget>
    </View>
  );
}

function Glows({ palette }: { palette: HomePalette }) {
  const { width, height } = useWindowDimensions();
  const [top, middle, bottom] = palette.glows;
  const spots =
    width >= PANEL_WINDOW
      ? [
          { color: top, cx: width * 1.01, cy: height * 0.1, rx: 560, ry: 420 },
          { color: middle, cx: width * 0.03, cy: height * 0.88, rx: 420, ry: 380 },
          { color: bottom, cx: width * 0.92, cy: height, rx: 520, ry: 360 },
        ]
      : [
          { color: top, cx: width * 1.02, cy: height * 0.14, rx: 240, ry: 200 },
          { color: middle, cx: width * -0.06, cy: height * 0.73, rx: 300, ry: 220 },
          { color: bottom, cx: width * 0.74, cy: height * 0.99, rx: 280, ry: 170 },
        ];
  return (
    <Svg
      width={width}
      height={height}
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Defs>
        {spots.map((spot, index) => (
          <RadialGradient key={spot.color} id={`glow${index}`} cx="50%" cy="50%" r="50%">
            <Stop
              offset="0"
              stopColor={spot.color.slice(0, 7)}
              stopOpacity={Number.parseInt(spot.color.slice(7) || "FF", 16) / 255}
            />
            <Stop offset="0.73" stopColor={spot.color.slice(0, 7)} stopOpacity={0} />
          </RadialGradient>
        ))}
      </Defs>
      {spots.map((spot, index) => (
        <Ellipse key={spot.color} {...spot} fill={`url(#glow${index})`} color={undefined} />
      ))}
    </Svg>
  );
}

/**
 * Android blurs by intensity / reduction, and paints a grey tint that grows with the intensity
 * alone. So little intensity and a small reduction: a wide blur that keeps the colours behind it.
 */
const BLUR_INTENSITY = 24;
const BLUR_REDUCTION = 0.8;

/** A floating surface: blurred when glass is on and there is something to blur, else solid. */
export function Glass({
  surface,
  overPictures = false,
  style,
  children,
}: {
  surface: "bar" | "sheet";
  /** Web pages of any colour pass under this one, so its words need more to sit on. */
  overPictures?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const palette = useHomePalette();
  const glass = useGlass();
  const target = use(BlurTarget);
  if (!glass || !target) {
    return <View style={[{ backgroundColor: palette.card }, styles.lift, style]}>{children}</View>;
  }
  return (
    <View style={[styles.clip, style]}>
      <BlurView
        style={StyleSheet.absoluteFill}
        intensity={BLUR_INTENSITY}
        blurReductionFactor={BLUR_REDUCTION}
        tint={palette.dark ? "dark" : "light"}
        blurMethod="dimezisBlurViewSdk31Plus"
        blurTarget={target}
      />
      {/* The blur reads the page itself, not the shade over it, so a sheet brings that along. Light
          cards that pass under a dark bar would drown its words, so it holds some of them back. */}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          surface === "sheet"
            ? { backgroundColor: palette.glass.scrim }
            : {
                backgroundColor: palette.card,
                opacity: overPictures ? 0.82 : palette.dark ? 0.4 : 0,
              },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: palette.glass[surface],
            borderColor: palette.glass.edge,
            borderTopColor: palette.glass.shine,
            borderWidth: 1,
          },
          radiusOf(style),
        ]}
      />
      {children}
    </View>
  );
}

/** On dark glass, filled buttons and cards catch the same thin light as the glass itself. */
export function useGlassEdge(): ViewStyle | null {
  const palette = useHomePalette();
  const glass = useGlass();
  return glass && palette.dark ? { borderWidth: 1, borderColor: palette.glass.edge } : null;
}

function radiusOf(style: StyleProp<ViewStyle>): ViewStyle {
  const flat = StyleSheet.flatten(style) ?? {};
  return {
    borderRadius: flat.borderRadius,
    borderTopLeftRadius: flat.borderTopLeftRadius,
    borderTopRightRadius: flat.borderTopRightRadius,
    borderBottomLeftRadius: flat.borderBottomLeftRadius,
    borderBottomRightRadius: flat.borderBottomRightRadius,
  };
}

/** A window this wide shows a sheet as a panel in its middle. */
export const PANEL_WINDOW = 600;

/**
 * A sheet inside the app's own window, so glass can blur what is behind it (a native modal is its
 * own window). Back, a tap outside and the close button all call `onClose`. It rises with the
 * keyboard. Mount it to open it.
 */
export function HomeSheet({
  label,
  onClose,
  children,
  footer,
  scroll = true,
}: {
  /** What a screen reader announces the sheet as. */
  label: string;
  onClose: () => void;
  children: ReactNode;
  /** Stays in view under the scrolling content: the main buttons. */
  footer?: ReactNode;
  scroll?: boolean;
}) {
  const palette = useHomePalette();
  const glass = useGlass();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const panel = width >= PANEL_WINDOW;
  const { t } = useLingui();
  const keyboard = useReanimatedKeyboardAnimation();
  // The keyboard's own height already includes the home bar's room. It lifts a sheet's content
  // and moves a panel's middle.
  // Without a footer the content itself runs down to the edge, and ends clear of it.
  const runsOut = scroll && !footer;
  const lift = useAnimatedStyle(() => {
    const room = panel ? 24 : Math.max(insets.bottom, -keyboard.height.value) + 14;
    return { paddingBottom: runsOut ? Math.max(0, -keyboard.height.value) : room };
  });
  const place = useAnimatedStyle(() => ({
    paddingBottom: panel ? Math.max(insets.bottom, -keyboard.height.value) + 24 : 0,
  }));
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose]);
  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View
        entering={FadeIn.duration(180)}
        exiting={FadeOut.duration(140)}
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: glass ? palette.glass.scrim : palette.scrim },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t`Close`}
          style={styles.fill}
          onPress={onClose}
        />
      </Animated.View>
      <Animated.View
        entering={SlideInDown.duration(260).easing(Easing.out(Easing.cubic))}
        exiting={SlideOutDown.duration(200)}
        style={[
          styles.sheetPlace,
          panel && [
            styles.panelPlace,
            {
              paddingTop: insets.top + 24,
              paddingLeft: insets.left + 24,
              paddingRight: insets.right + 24,
            },
          ],
          place,
        ]}
        pointerEvents="box-none"
      >
        <Glass
          surface="sheet"
          style={panel ? styles.panel : [styles.sheet, { maxHeight: height - insets.top - 24 }]}
        >
          <Animated.View
            accessibilityLabel={label}
            style={[styles.sheetBody, panel && styles.panelBody, lift]}
          >
            {panel ? null : (
              <View
                style={[
                  styles.handle,
                  { backgroundColor: glass ? palette.glass.shine : palette.quiet },
                ]}
              />
            )}
            {scroll ? (
              <ScrollView
                style={styles.sheetScroll}
                contentContainerStyle={
                  runsOut && { paddingBottom: panel ? 24 : insets.bottom + 14 }
                }
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {children}
              </ScrollView>
            ) : (
              children
            )}
            {footer}
          </Animated.View>
        </Glass>
      </Animated.View>
    </View>
  );
}

const TEXT = {
  title: { fontSize: 31, lineHeight: 37, fontWeight: "600", letterSpacing: -0.7 },
  ask: { fontSize: 24, lineHeight: 31, fontWeight: "500", letterSpacing: -0.5 },
  heading: { fontSize: 18, lineHeight: 23, fontWeight: "600", letterSpacing: -0.2 },
  row: { fontSize: 16, lineHeight: 21, fontWeight: "500" },
  section: { fontSize: 15, lineHeight: 20, fontWeight: "600" },
  small: { fontSize: 14.5, lineHeight: 19, fontWeight: "400" },
} as const satisfies Record<string, TextStyle>;

export function HomeText({
  variant = "row",
  color,
  style,
  ...props
}: TextProps & { variant?: keyof typeof TEXT; color?: string }) {
  const palette = useHomePalette();
  return (
    <Text
      {...props}
      style={[TEXT[variant], { color: color ?? palette.ink }, styles.start, style]}
    />
  );
}

/** `hero` sits on the filled Needs you card. */
export function HomeButton({
  label,
  onPress,
  tone = "strong",
  icon,
  busy = false,
  disabled = false,
  size = "large",
  style,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  tone?: "strong" | "quiet" | "hero";
  icon?: SymbolName;
  busy?: boolean;
  disabled?: boolean;
  size?: "large" | "small";
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}) {
  const palette = useHomePalette();
  const glass = useGlass();
  const edge = useGlassEdge();
  const off = disabled || busy;
  const [background, ink] =
    tone === "hero"
      ? [palette.heroButton, palette.heroOnButton]
      : tone === "quiet"
        ? [glass ? palette.glass.quiet : palette.quiet, palette.ink]
        : [palette.strong, palette.onStrong];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        size === "small" && styles.buttonSmall,
        { backgroundColor: background },
        tone === "strong" && edge,
        disabled && !busy && { backgroundColor: palette.quiet },
        pressed && styles.pressed,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={ink} />
      ) : (
        <>
          {icon ? <NativeSymbol {...icon} size={20} color={disabled ? palette.soft : ink} /> : null}
          <Text
            numberOfLines={1}
            style={[
              size === "small" ? styles.buttonSmallLabel : styles.buttonLabel,
              { color: disabled ? palette.soft : ink },
            ]}
          >
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

export function HomeIconButton({
  label,
  icon,
  onPress,
  filled = false,
  size = 44,
}: {
  label: string;
  icon: SymbolName;
  onPress: () => void;
  filled?: boolean;
  size?: number;
}) {
  const palette = useHomePalette();
  const glass = useGlass();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={Math.max(0, (48 - size) / 2)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.icon,
        { width: size, height: size, borderRadius: size / 2 },
        filled && { backgroundColor: glass ? palette.glass.quiet : palette.quiet },
        pressed && styles.pressed,
      ]}
    >
      <NativeSymbol {...icon} size={Math.round(size * 0.5)} color={palette.ink} />
    </Pressable>
  );
}

/** One of a few choices, such as Low, Normal, Urgent. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const palette = useHomePalette();
  const glass = useGlass();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[
        styles.segmented,
        {
          backgroundColor: glass
            ? palette.dark
              ? palette.glass.solid
              : palette.glass.quiet
            : palette.quiet,
        },
      ]}
    >
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: chosen }}
            onPress={() => {
              hapticSelection();
              onChange(option.value);
            }}
            style={[styles.segment, chosen && { backgroundColor: palette.chosen }]}
          >
            <Text style={[styles.segmentLabel, { color: chosen ? palette.ink : palette.soft }]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function HomeCard({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = useHomePalette();
  return <View style={[styles.card, { backgroundColor: palette.card }, style]}>{children}</View>;
}

/** The round letter that opens Settings, with whatever belongs at the other end. */
export function HomeTopBar({
  initial,
  onSettings,
  children,
}: {
  initial: string;
  onSettings: () => void;
  children?: ReactNode;
}) {
  const palette = useHomePalette();
  const glass = useGlass();
  const insets = useSafeAreaInsets();
  const { t } = useLingui();
  return (
    <View style={[styles.top, { paddingTop: insets.top + 10 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t`Settings`}
        hitSlop={6}
        onPress={onSettings}
        style={({ pressed }) => [
          styles.letter,
          { backgroundColor: glass ? palette.glass.quiet : palette.quiet },
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.letterText, { color: palette.ink }]}>{initial}</Text>
      </Pressable>
      <View style={styles.topEnd}>{children}</View>
    </View>
  );
}

/** Keeps a value while its sheet animates away. */
export function useLastValue<T>(value: T | null): T | null {
  const [last, setLast] = useState(value);
  if (value !== null && value !== last) setLast(value);
  return value ?? last;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  start: { textAlign: "auto" },
  clip: { overflow: "hidden" },
  lift: {
    shadowColor: "black",
    shadowOpacity: 0.16,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  pressed: { opacity: 0.72 },
  sheetPlace: { flex: 1, justifyContent: "flex-end" },
  sheet: { borderTopLeftRadius: 30, borderTopRightRadius: 30 },
  panelPlace: { justifyContent: "center", alignItems: "center" },
  panel: { width: "100%", maxWidth: 660, flexShrink: 1, borderRadius: 34 },
  panelBody: { paddingHorizontal: 24, paddingTop: 24 },
  sheetBody: { flexShrink: 1, paddingHorizontal: 16, paddingTop: 10, gap: 12 },
  sheetScroll: { flexGrow: 0, flexShrink: 1 },
  handle: { alignSelf: "center", width: 38, height: 4, borderRadius: 2 },
  button: {
    minHeight: 50,
    borderRadius: 25,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  buttonSmall: { minHeight: 44, borderRadius: 22, paddingHorizontal: 18 },
  buttonLabel: { fontSize: 17, fontWeight: "600" },
  buttonSmallLabel: { fontSize: 15.5, fontWeight: "600" },
  icon: { alignItems: "center", justifyContent: "center" },
  segmented: { flexDirection: "row", maxWidth: "100%", borderRadius: 25, padding: 4 },
  segment: {
    flexShrink: 1,
    minHeight: 42,
    justifyContent: "center",
    paddingHorizontal: 11,
    borderRadius: 21,
  },
  segmentLabel: { fontSize: 15, fontWeight: "500" },
  card: { borderRadius: 26, marginHorizontal: HOME_CARD_INSET },
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: HOME_GUTTER - 2,
    paddingBottom: 10,
  },
  topEnd: { flexDirection: "row", alignItems: "center", gap: 6 },
  letter: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  letterText: { fontSize: 16, fontWeight: "600" },
});
