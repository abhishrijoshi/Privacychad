import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ColorTokens, ResolvedAppearance } from "./index.js";
import { darkTokens, lightTokens, webDarkTokens, webLightTokens } from "./index.js";
import {
  COLOR_THEMES,
  colorThemeSwatches,
  compositeColor,
  contrastRatio,
  normalizeColorTheme,
  renderThemesCss,
  themedTokens,
  webThemedTokens,
} from "./themes.js";

const APPEARANCES = ["light", "dark"] as const satisfies ResolvedAppearance[];
const base = { light: lightTokens, dark: darkTokens };
const webBase = { light: webLightTokens, dark: webDarkTokens };

function each(run: (theme: (typeof COLOR_THEMES)[number], appearance: ResolvedAppearance) => void) {
  for (const theme of COLOR_THEMES) for (const appearance of APPEARANCES) run(theme, appearance);
}

/** How far a colour is from grey, 0 to 1: the largest channel gap. */
function chroma(color: string): number {
  const hex = compositeColor(color, "#808080").slice(1);
  const parts = [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  return (Math.max(...parts) - Math.min(...parts)) / 255;
}

describe("colour themes", () => {
  it("falls back to Default for anything unknown", () => {
    expect(normalizeColorTheme(null)).toBe("default");
    expect(normalizeColorTheme("neon")).toBe("default");
    expect(normalizeColorTheme("forest")).toBe("forest");
  });

  it("keeps the approved light colours exactly", () => {
    expect(colorThemeSwatches.default.light).toEqual({
      page: "#F7F6F3",
      card: "#FFFFFF",
      ink: "#2B2A27",
      accent: "#6B6B66",
    });
    expect(colorThemeSwatches.midnight.dark).toEqual({
      page: "#000000",
      card: "#141414",
      ink: "#E8E6E1",
      accent: "#7D8590",
    });
    expect(colorThemeSwatches.paper.light).toEqual({
      page: "#F3EEE4",
      card: "#FAF7F0",
      ink: "#3A332A",
      accent: "#9C8566",
    });
    expect(colorThemeSwatches.contrast.light).toEqual({
      page: "#FFFFFF",
      card: "#F0F0F0",
      ink: "#000000",
      accent: "#1F3A6B",
    });
    expect(colorThemeSwatches.forest.light).toEqual({
      page: "#F4F2EC",
      card: "#E7EAE2",
      ink: "#2F3A2E",
      accent: "#6E7F64",
    });
  });

  it("sets every slot of both palettes", () => {
    each((theme, appearance) => {
      const mobile = themedTokens(base[appearance], theme, appearance);
      const web = webThemedTokens(webBase[appearance], theme, appearance);
      expect(Object.keys(mobile).sort()).toEqual(Object.keys(base[appearance]).sort());
      expect(Object.keys(web).sort()).toEqual(Object.keys(webBase[appearance]).sort());
      for (const value of [...Object.values(mobile), ...Object.values(web)]) {
        expect(value).toMatch(/^(#[0-9A-F]{6}([0-9A-F]{2})?|rgba\(.+\))$/i);
      }
    });
  });

  it("keeps text easy to read on every surface", () => {
    each((theme, appearance) => {
      for (const palette of [
        themedTokens(base[appearance], theme, appearance),
        webThemedTokens(webBase[appearance], theme, appearance),
      ] as ColorTokens[]) {
        const surfaces = [palette.background, palette.card, palette.dialog];
        const where = `${theme} ${appearance}`;
        for (const surface of surfaces) {
          expect(contrastRatio(palette.foreground, surface), where).toBeGreaterThanOrEqual(7);
          expect(contrastRatio(palette.mutedForeground, surface), where).toBeGreaterThanOrEqual(
            4.5,
          );
          expect(contrastRatio(palette.link, surface), where).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(palette.destructive, surface), where).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(palette.success, surface), where).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(palette.warning, surface), where).toBeGreaterThanOrEqual(4.5);
        }
        expect(
          contrastRatio(palette.faintForeground, palette.background),
          where,
        ).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(palette.ring, palette.background), where).toBeGreaterThanOrEqual(3);
        expect(
          contrastRatio(palette.primaryForeground, palette.primary),
          where,
        ).toBeGreaterThanOrEqual(7);
        expect(
          contrastRatio(palette.chatUserForeground, palette.chatUser),
          where,
        ).toBeGreaterThanOrEqual(4.5);
        expect(palette.statusWorking).toBe(palette.link);
      }
    });
  });

  it("stays soft: no bright surfaces or accents", () => {
    for (const theme of COLOR_THEMES) {
      for (const appearance of APPEARANCES) {
        const { page, card, ink, accent } = colorThemeSwatches[theme][appearance];
        for (const color of [page, card, ink])
          expect(chroma(color), theme).toBeLessThanOrEqual(0.1);
        expect(chroma(accent), theme).toBeLessThanOrEqual(0.32);
      }
    }
  });

  it("matches the generated themes.css", () => {
    const css = readFileSync(fileURLToPath(new URL("./themes.css", import.meta.url)), "utf8");
    expect(css).toBe(renderThemesCss(webBase));
  });

  it("weighs the same as the base blocks so a server's own theme still wins", () => {
    const css = renderThemesCss(webBase);
    for (const theme of COLOR_THEMES) {
      expect(css).toContain(`:where([data-theme="light"])[data-color-theme="${theme}"] {`);
      expect(css).toContain(`:where(:not([data-theme="light"]))[data-color-theme="${theme}"] {`);
    }
    expect(css).not.toMatch(/url\(|@import|expression/);
  });
});
