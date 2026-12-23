import { describe, expect, it } from "vitest";
import { homePalette, onGlass } from "./home-palette.js";
import { darkTokens, lightTokens } from "./index.js";
import { COLOR_THEMES, compositeColor, contrastRatio, themedTokens } from "./themes.js";

const base = { light: lightTokens, dark: darkTokens };

describe("home palette", () => {
  for (const theme of COLOR_THEMES)
    for (const appearance of ["light", "dark"] as const)
      it(`reads easily in ${theme} ${appearance}, with and without glass`, () => {
        const p = homePalette(themedTokens(base[appearance], theme, appearance), theme, appearance);
        const pairs: [string, string, number][] = [
          [p.ink, p.page, 7],
          [p.ink, p.card, 7],
          [p.soft, p.card, 4.5],
          [p.soft, p.page, 4.5],
          [p.soft, p.quiet, 4.5],
          [p.ink, p.chosen, 4.5],
          [p.done, p.page, 4.5],
          [p.done, p.quiet, 4.5],
          [p.bad, p.quiet, 4.5],
          [p.onStrong, p.strong, 4.5],
          [p.pick, p.card, 3],
          [p.heroInk, p.hero, 7],
          [p.heroSoft, p.hero, 4.5],
          [p.heroOnButton, p.heroButton, 7],
          [p.heroOnChip, p.heroChip, 4.5],
          [p.warn, p.warnFill, 4.5],
        ];
        // The brightest and darkest things that can sit behind glass: a filled card's pale
        // button and the page itself, blurred to at most half strength.
        const behind = [p.page, compositeColor(`${p.heroButton}80`, p.hero), p.hero];
        for (const under of behind) {
          const dimmed = compositeColor(p.glass.scrim, under);
          const sheet = compositeColor(p.glass.sheet, dimmed);
          pairs.push([p.ink, sheet, 4.5], [p.ink, compositeColor(p.glass.solid, sheet), 7]);
          pairs.push([p.soft, compositeColor(p.glass.solid, sheet), 4.5]);
        }
        for (const [text, surface, ratio] of pairs)
          expect(contrastRatio(text, surface), `${text} on ${surface}`).toBeGreaterThanOrEqual(
            ratio,
          );
      });

  for (const theme of COLOR_THEMES)
    for (const appearance of ["light", "dark"] as const)
      it(`keeps ${theme} ${appearance} readable on the lights behind glass`, () => {
        const p = onGlass(
          homePalette(themedTokens(base[appearance], theme, appearance), theme, appearance),
        );
        for (const glow of p.glows) {
          const lit = compositeColor(glow, p.page);
          for (const text of [p.ink, p.soft, p.done, p.warn, p.bad])
            expect(contrastRatio(text, lit), `${text} on ${lit}`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(p.pick, lit)).toBeGreaterThanOrEqual(3);
        }
      });
});
