import type { ColorTokens, ResolvedAppearance, WebColorTokens } from "./index.js";
import { cssVariableName } from "./index.js";

/**
 * Colour themes, picked per device beside System/Light/Dark. Each one recolours the surfaces,
 * ink and accent of the base palettes, in both appearances, and leaves status colours (unread,
 * working, page icons) alone. Every theme stays soft: muted surfaces and a quiet accent, with
 * contrast coming from light against dark rather than from bright colour.
 */
export const COLOR_THEMES = [
  "default",
  "green",
  "midnight",
  "paper",
  "contrast",
  "forest",
] as const;

export type ColorTheme = (typeof COLOR_THEMES)[number];

export const UI_COLOR_THEME_STORAGE_KEY = "rakazo.uiColorTheme";

/** The four colours a theme is chosen by; everything else is derived from them. */
export type ThemeSwatch = {
  /** Page background. */
  page: string;
  /** Raised surfaces: cards, list cells, the composer. */
  card: string;
  /** Text and the primary button. */
  ink: string;
  /** Links, the focus ring and the working state, deepened where text needs it. */
  accent: string;
};

export const colorThemeSwatches = {
  default: {
    light: { page: "#F7F6F3", card: "#FFFFFF", ink: "#2B2A27", accent: "#6B6B66" },
    dark: { page: "#1A1918", card: "#242321", ink: "#ECEAE5", accent: "#A3A19B" },
  },
  green: {
    light: { page: "#E8ECE2", card: "#FBFCF8", ink: "#213026", accent: "#4F6B58" },
    dark: { page: "#000000", card: "#131715", ink: "#EDF1EC", accent: "#8FB59E" },
  },
  midnight: {
    light: { page: "#F2F3F5", card: "#FFFFFF", ink: "#1E2228", accent: "#5B6573" },
    dark: { page: "#000000", card: "#141414", ink: "#E8E6E1", accent: "#7D8590" },
  },
  paper: {
    light: { page: "#F3EEE4", card: "#FAF7F0", ink: "#3A332A", accent: "#9C8566" },
    dark: { page: "#1C1915", card: "#26221D", ink: "#ECE4D6", accent: "#B39E80" },
  },
  contrast: {
    light: { page: "#FFFFFF", card: "#F0F0F0", ink: "#000000", accent: "#1F3A6B" },
    dark: { page: "#000000", card: "#141414", ink: "#FFFFFF", accent: "#9DB4DB" },
  },
  forest: {
    light: { page: "#F4F2EC", card: "#E7EAE2", ink: "#2F3A2E", accent: "#6E7F64" },
    dark: { page: "#151A14", card: "#1E241D", ink: "#E3E8DE", accent: "#93A587" },
  },
} as const satisfies Record<ColorTheme, Record<ResolvedAppearance, ThemeSwatch>>;

/** Slots a theme draws itself instead of deriving them from its swatch. */
const colorThemeSlots: Partial<
  Record<ColorTheme, Record<ResolvedAppearance, Partial<WebColorTokens>>>
> = {
  // Green's main button is its deep green, not its ink.
  green: {
    light: {
      primary: "#2C4537",
      primaryHover: "#3A5646",
      primaryForeground: "#F4F7EF",
      chatUser: "#2C4537",
      chatUserForeground: "#F4F7EF",
      muted: "#DCE3D5",
      mutedForeground: "#56655A",
      faintForeground: "#626D65",
      border: "#DDE3D6",
      sidebar: "#DFE5D8",
    },
    dark: {
      primary: "#375946",
      primaryHover: "#446B55",
      primaryForeground: "#F4F7EF",
      chatUser: "#2C4537",
      chatUserForeground: "#F1F4EB",
      muted: "#232A26",
      mutedForeground: "#A6B0A9",
      faintForeground: "#8B958E",
      border: "#252B28",
      sidebar: "#0B0E0C",
    },
  },
};

export function isColorTheme(value: string | null | undefined): value is ColorTheme {
  return (COLOR_THEMES as readonly string[]).includes(value ?? "");
}

export function normalizeColorTheme(raw: string | null | undefined): ColorTheme {
  return isColorTheme(raw) ? raw : "default";
}

type Rgb = [number, number, number];

function parseHex(color: string): Rgb {
  const hex = color.replace("#", "").slice(0, 6);
  return [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as Rgb;
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b]
    .map((part) => Math.round(part).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

/** `from` moved `amount` (0 to 1) of the way to `to`. */
export function mixColor(from: string, to: string, amount: number): string {
  const a = parseHex(from);
  const b = parseHex(to);
  return toHex(a.map((part, i) => part + ((b[i] as number) - part) * amount) as Rgb);
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(color: string): number {
  const [r, g, b] = parseHex(color).map(channel) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** A `#RRGGBBAA` colour drawn over an opaque background, as the eye sees it. */
export function compositeColor(color: string, background: string): string {
  const alphaHex = color.replace("#", "").slice(6, 8);
  if (!alphaHex) return color.slice(0, 7).toUpperCase();
  return mixColor(background, color.slice(0, 7), Number.parseInt(alphaHex, 16) / 255);
}

/** WCAG contrast ratio between two colours; a translucent foreground is drawn over the background. */
export function contrastRatio(foreground: string, background: string): number {
  const a = luminance(compositeColor(foreground, background));
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** The colour, moved toward `toward` in small steps until it reads at `ratio` on every background. */
export function readable(
  color: string,
  backgrounds: string[],
  ratio: number,
  toward: string,
): string {
  let current = color.slice(0, 7);
  for (let step = 0; step < 40; step++) {
    if (backgrounds.every((background) => contrastRatio(current, background) >= ratio)) {
      return current;
    }
    current = mixColor(current, toward, 0.08);
  }
  return toward;
}

function ink(color: string, alpha: string): string {
  return `${color}${alpha}`;
}

/**
 * The palette slots a theme sets, built from its swatch. Translucent slots (secondary text,
 * borders, hover fills) are the theme's ink at an opacity, as in the base web palette.
 */
export function colorThemeOverlay(
  theme: ColorTheme,
  appearance: ResolvedAppearance,
): Partial<WebColorTokens> {
  const swatch = colorThemeSwatches[theme][appearance];
  const dark = appearance === "dark";
  const { page, card } = swatch;
  const text = swatch.ink;
  // Modals sit a step above the page: halfway to the card in dark, the lighter surface in light.
  const dialog = dark ? mixColor(page, card, 0.5) : luminance(card) > luminance(page) ? card : page;
  const chatUser = dark ? mixColor(card, text, 0.14) : text;
  return {
    background: page,
    dialog,
    foreground: text,
    card,
    cardForeground: text,
    popover: dark ? card : dialog,
    popoverForeground: text,
    glassFill: dark ? mixColor(card, text, 0.05) : dialog,
    glassStroke: ink(text, dark ? "26" : "16"),
    primary: text,
    primaryHover: mixColor(text, page, 0.15),
    primaryDisabled: ink(text, dark ? "21" : "26"),
    primaryForeground: page,
    secondary: ink(text, dark ? "14" : "0F"),
    secondaryForeground: text,
    chatUser,
    chatUserForeground: dark ? text : page,
    muted: card,
    mutedForeground: ink(text, dark ? "B3" : "B8"),
    faintForeground: ink(text, "99"),
    accent: ink(text, dark ? "1A" : "0F"),
    accentForeground: text,
    border: ink(text, dark ? "1A" : "1F"),
    input: ink(text, dark ? "38" : "3D"),
    ring: readable(swatch.accent, [page], 3, text),
    sidebar: dark ? page : mixColor(page, text, 0.03),
    sidebarForeground: text,
    sidebarBorder: ink(text, dark ? "0F" : "1F"),
    sidebarAccent: ink(text, "14"),
    sidebarAccentForeground: text,
    scrollbar: ink(text, dark ? "38" : "3D"),
    scrollbarHover: ink(text, dark ? "80" : "85"),
    ...colorThemeSlots[theme]?.[appearance],
  };
}

/**
 * Links stay blue so they still read as links, softened toward the theme's accent. They and the
 * status inks keep their hue but are deepened (or lifted) until they read on the theme's surfaces.
 */
function readableStatus<T extends ColorTokens>(
  palette: T,
  theme: ColorTheme,
  appearance: ResolvedAppearance,
): T {
  const { page, card, ink: text, accent } = colorThemeSwatches[theme][appearance];
  const surfaces = [page, card, palette.dialog];
  const link = readable(mixColor(palette.link, accent, 0.4), surfaces, 4.5, text);
  return {
    ...palette,
    link,
    statusWorking: link,
    destructive: readable(palette.destructive, surfaces, 4.5, text),
    success: readable(palette.success, surfaces, 4.5, text),
    warning: readable(palette.warning, surfaces, 4.5, text),
  };
}

function pick<T extends object>(overlay: Partial<WebColorTokens>, base: T): Partial<T> {
  return Object.fromEntries(Object.entries(overlay).filter(([key]) => key in base)) as Partial<T>;
}

/** The mobile palette for a theme: `base` is `tokensForAppearance(appearance)`. */
export function themedTokens(
  base: ColorTokens,
  theme: ColorTheme,
  appearance: ResolvedAppearance,
): ColorTokens {
  return readableStatus(
    { ...base, ...pick(colorThemeOverlay(theme, appearance), base) },
    theme,
    appearance,
  );
}

/** The web and Electron palette for a theme: `base` is `webTokensForAppearance(appearance)`. */
export function webThemedTokens(
  base: WebColorTokens,
  theme: ColorTheme,
  appearance: ResolvedAppearance,
): WebColorTokens {
  return readableStatus({ ...base, ...colorThemeOverlay(theme, appearance) }, theme, appearance);
}

/**
 * The CSS in `themes.css`, loaded after `tokens.css`. Each block weighs the same as the base
 * `[data-theme]` blocks (`:where()` adds nothing), so it wins by coming later, while a server's
 * own instance theme (`html[data-theme=…]`) still wins over both.
 */
export function renderThemesCss(base: Record<ResolvedAppearance, WebColorTokens>): string {
  const blocks: string[] = [
    "/* Generated by `pnpm --filter @rakazo/ui-tokens generate`. Edit src/themes.ts instead. */",
  ];
  for (const theme of COLOR_THEMES) {
    for (const appearance of ["dark", "light"] as const) {
      const palette = webThemedTokens(base[appearance], theme, appearance);
      const changed = (Object.keys(palette) as (keyof WebColorTokens)[]).filter(
        (key) => palette[key] !== base[appearance][key],
      );
      const scope =
        appearance === "dark"
          ? ':where(:not([data-theme="light"]))'
          : ':where([data-theme="light"])';
      const lines = changed.map(
        (key) => `  ${cssVariableName(key)}: ${palette[key].toLowerCase()};`,
      );
      blocks.push(`${scope}[data-color-theme="${theme}"] {\n${lines.join("\n")}\n}`);
    }
  }
  return `${blocks.join("\n\n")}\n`;
}
