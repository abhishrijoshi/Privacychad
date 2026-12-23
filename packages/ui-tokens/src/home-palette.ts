import type { ColorTokens, ResolvedAppearance } from "./index.js";
import type { ColorTheme } from "./themes.js";
import { colorThemeSwatches, compositeColor, mixColor, readable } from "./themes.js";

/**
 * The palette of the Today design, shared by every surface that draws it. It adds the slots the
 * base palette has no name for: the filled "Needs you" card, quiet chips, the soft lights behind
 * glass and the glass itself. Green draws its own; every other theme derives them from its swatch.
 */
export type HomePalette = {
  dark: boolean;
  page: string;
  card: string;
  /** Chips, the segmented control's track, quiet buttons. */
  quiet: string;
  /** The chosen part of a segmented control. */
  chosen: string;
  line: string;
  ink: string;
  soft: string;
  /** Finished tasks. Still readable. */
  done: string;
  /** The main button and the counters. */
  strong: string;
  onStrong: string;
  /** The outline of a picked agent and the text cursor. */
  pick: string;
  hero: string;
  heroInk: string;
  heroSoft: string;
  heroButton: string;
  heroOnButton: string;
  heroChip: string;
  heroOnChip: string;
  warn: string;
  warnFill: string;
  bad: string;
  /** Behind an open sheet. */
  scrim: string;
  /** Soft lights behind glass: top end, middle start, bottom. Drawn only when glass is on. */
  glows: readonly [string, string, string];
  glass: {
    /** Over the blur, thin: the bar. */
    bar: string;
    /** Over the blur, thicker, because text sits on it: sheets. */
    sheet: string;
    /** Where words people must read sit: the message, the address, the amount. */
    solid: string;
    /** Quiet chips and buttons on glass. */
    quiet: string;
    edge: string;
    shine: string;
    /** Behind an open sheet, lighter than `scrim` so the colour still shows through. */
    scrim: string;
  };
};

const PALE = "#EDF1E5";

function alpha(color: string, opacity: number): string {
  return `${color.slice(0, 7)}${Math.round(opacity * 255)
    .toString(16)
    .padStart(2, "0")
    .toUpperCase()}`;
}

function glassFor(dark: boolean, page: string, card: string, ink: string): HomePalette["glass"] {
  return dark
    ? {
        bar: "#FFFFFF1A",
        sheet: alpha(mixColor(card, "#FFFFFF", 0.05), 0.62),
        solid: alpha(page, 0.6),
        quiet: "#FFFFFF1F",
        edge: "#FFFFFF24",
        shine: "#FFFFFF47",
        scrim: "#0000004D",
      }
    : {
        bar: alpha(card, 0.6),
        sheet: alpha(card, 0.78),
        solid: alpha(page, 0.86),
        quiet: alpha(ink, 0.09),
        edge: "#FFFFFF8C",
        shine: "#FFFFFFD9",
        scrim: alpha(ink, 0.22),
      };
}

/** Green, as drawn. */
const green: Record<ResolvedAppearance, HomePalette> = {
  light: {
    dark: false,
    page: "#E8ECE2",
    card: "#FBFCF8",
    quiet: "#DCE3D5",
    chosen: "#FBFCF8",
    line: "#DDE3D6",
    ink: "#213026",
    soft: "#56655A",
    done: "#5B665E",
    strong: "#2C4537",
    onStrong: "#F4F7EF",
    pick: "#2C4537",
    hero: "#2C4537",
    heroInk: "#F1F4EB",
    heroSoft: "#B9C8BC",
    heroButton: PALE,
    heroOnButton: "#213026",
    heroChip: "#4A5540",
    heroOnChip: "#E9CD9D",
    warn: "#7A4E16",
    warnFill: "#F1E6D0",
    bad: "#9A3D37",
    scrim: "#121A1561",
    glows: ["#8FB09A8C", "#9DB9C280", "#D8BE938C"],
    glass: glassFor(false, "#E8ECE2", "#FBFCF8", "#213026"),
  },
  dark: {
    dark: true,
    page: "#000000",
    card: "#131715",
    quiet: "#232A26",
    chosen: "#46524B",
    line: "#252B28",
    ink: "#EDF1EC",
    soft: "#A6B0A9",
    done: "#8B958E",
    strong: "#375946",
    onStrong: "#F4F7EF",
    pick: "#8FB59E",
    hero: "#2C4537",
    heroInk: "#F1F4EB",
    heroSoft: "#B9C8BC",
    heroButton: PALE,
    heroOnButton: "#213026",
    heroChip: "#4A5540",
    heroOnChip: "#E9CD9D",
    warn: "#E0BC84",
    warnFill: "#3A3020",
    bad: "#E09A93",
    scrim: "#00000080",
    glows: ["#4A786280", "#466C7A6B", "#A8804E5C"],
    glass: glassFor(true, "#000000", "#131715", "#EDF1EC"),
  },
};

/** `tokens` is the theme's own palette, from `themedTokens`. */
export function homePalette(
  tokens: ColorTokens,
  theme: ColorTheme,
  appearance: ResolvedAppearance,
): HomePalette {
  if (theme === "green") return green[appearance];
  const dark = appearance === "dark";
  const { page, card, ink, accent } = colorThemeSwatches[theme][appearance];
  const other = colorThemeSwatches[theme][dark ? "light" : "dark"];
  // The filled card is the accent, deepened until pale text reads on it in both appearances.
  const heroInk = mixColor(dark ? ink : other.ink, "#FFFFFF", 0.35);
  let hero = mixColor(accent, dark ? page : ink, dark ? 0.62 : 0.55);
  for (let step = 0; step < 20 && readable(heroInk, [hero], 8.5, "#FFFFFF") !== heroInk; step++)
    hero = mixColor(hero, "#000000", 0.08);
  const heroOnButton = dark ? page : ink;
  const quiet = mixColor(dark ? card : page, ink, 0.08);
  const warnFill = mixColor(card, tokens.warning, dark ? 0.16 : 0.12);
  return {
    dark,
    page,
    card,
    quiet,
    chosen: dark ? mixColor(card, ink, 0.26) : mixColor(card, "#FFFFFF", 0.6),
    line: compositeColor(tokens.border, card),
    ink,
    soft: readable(compositeColor(tokens.mutedForeground, card), [card, page, quiet], 4.5, ink),
    done: readable(compositeColor(tokens.faintForeground, page), [page, card, quiet], 4.5, ink),
    strong: tokens.primary,
    onStrong: tokens.primaryForeground,
    pick: readable(accent, [card, page], 3, ink),
    hero,
    heroInk,
    heroSoft: readable(mixColor(heroInk, hero, 0.3), [hero], 4.5, heroInk),
    heroButton: heroInk,
    heroOnButton: readable(heroOnButton, [heroInk], 7, "#000000"),
    heroChip: mixColor(hero, "#E9CD9D", 0.14),
    heroOnChip: readable("#E9CD9D", [mixColor(hero, "#E9CD9D", 0.14)], 4.5, "#FFFFFF"),
    warn: readable(tokens.warning, [warnFill, card], 4.5, ink),
    warnFill,
    bad: readable(tokens.destructive, [card, page, quiet], 4.5, ink),
    scrim: dark ? "#00000080" : alpha(ink, 0.38),
    glows: [
      alpha(mixColor(accent, dark ? page : "#FFFFFF", 0.2), dark ? 0.5 : 0.42),
      alpha(mixColor(accent, "#5F8FA6", 0.6), dark ? 0.34 : 0.34),
      alpha(mixColor(accent, "#C39A62", 0.7), dark ? 0.32 : 0.4),
    ],
    glass: glassFor(dark, page, card, ink),
  };
}

/**
 * The palette while glass is on. The words are deepened (or lifted) until they read on the
 * brightest part of the soft lights, on a sheet, and on the quiet chips of one.
 */
export function onGlass(palette: HomePalette): HomePalette {
  const { page, card, glows, glass, ink } = palette;
  const lit = glows.map((glow) => compositeColor(glow, page));
  const under = [card, page, ...lit].map((color) =>
    compositeColor(glass.sheet, compositeColor(glass.scrim, color)),
  );
  const behind = [...lit, ...under, ...under.map((sheet) => compositeColor(glass.quiet, sheet))];
  const words = (color: string) => readable(color, behind, 4.5, ink);
  return {
    ...palette,
    soft: words(palette.soft),
    done: readable(palette.done, [...lit, ...under], 4.5, ink),
    warn: readable(palette.warn, [...behind, palette.warnFill], 4.5, ink),
    bad: words(palette.bad),
    pick: readable(palette.pick, behind, 3, ink),
  };
}
