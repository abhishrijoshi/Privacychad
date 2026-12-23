import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { webDarkTokens } from "@rakazo/ui-tokens";
import { COLOR_THEMES, colorThemeSwatches } from "@rakazo/ui-tokens/themes";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// theme.js runs before any module loads, so it cannot import the preferences or the tokens; these
// tests hold it to what the app itself works out a moment later.
const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
const html = read("../../../index.html");
const script = read("../../../public/theme.js");

function runScript({
  saved = {},
  systemLight = false,
  desktop = false,
  blocked = false,
  platform = "Linux x86_64",
  touch = 0,
}: {
  saved?: Record<string, string>;
  systemLight?: boolean;
  desktop?: boolean;
  blocked?: boolean;
  platform?: string;
  touch?: number;
} = {}) {
  const root = { dataset: {} as Record<string, string>, style: {} as Record<string, string> };
  const meta = { setAttribute: vi.fn() };
  const run = new Function("window", "document", "navigator", "localStorage", "matchMedia", script);
  run(
    desktop ? { rakazoDesktop: {} } : {},
    { documentElement: root, querySelector: () => meta },
    { platform, maxTouchPoints: touch },
    {
      getItem: (key: string) => {
        if (blocked) throw new Error("blocked");
        return saved[key] ?? null;
      },
    },
    () => ({ matches: systemLight }),
  );
  return { root, page: meta.setAttribute.mock.calls[0]?.[1] as string };
}

describe("index.html theme bootstrap", () => {
  it("starts from the web background for theme-color", () => {
    expect(html).toContain(
      `<meta name="theme-color" content="${webDarkTokens.background.toLowerCase()}" />`,
    );
  });

  it("loads the bootstrap as a file so the CSP needs no inline scripts", () => {
    expect(html).toContain('<script src="/theme.js"></script>');
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
  });

  it.each([
    ["MacIntel", 0, "mac"],
    ["MacIntel", 5, undefined],
    ["Win32", 0, undefined],
    ["Linux x86_64", 0, undefined],
  ] as const)("flags macOS (%s, %i touch points) for its regular weight", (platform, touch, os) => {
    expect(runScript({ platform, touch }).root.dataset.os).toBe(os);
  });

  it("raises regular text to 420 only on macOS", () => {
    const css = read("../../../../../packages/ui-web/src/styles.css");
    expect(css).toMatch(/:root\[data-os="mac"\] \{\s*--font-weight-normal: 420;\s*\}/);
    expect(read("../../styles.css")).toContain("font-weight: var(--font-weight-normal);");
  });

  it("knows every theme's page colour", () => {
    for (const theme of COLOR_THEMES)
      for (const appearance of ["light", "dark"] as const) {
        const { root, page } = runScript({
          saved: { "rakazo.uiColorTheme.home": theme, "rakazo.uiAppearance.home": appearance },
        });
        expect(root.dataset.colorTheme).toBe(theme);
        expect(page).toBe(colorThemeSwatches[theme][appearance].page.toLowerCase());
      }
  });

  it("opens in Green, light, when nothing is saved or storage is blocked", () => {
    const look = { design: "home", theme: "light", colorTheme: "green", glass: "off" };
    expect(runScript().root.dataset).toMatchObject(look);
    expect(runScript({ blocked: true }).root.dataset).toMatchObject(look);
  });
});

describe("theme.js and the app agree", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  const themes = { "rakazo.uiColorTheme": "paper", "rakazo.uiColorTheme.home": "midnight" };
  const cases: [string, Record<string, string>, boolean?][] = [
    ["nothing saved", {}],
    ["only the old design's look saved", { ...themes, "rakazo.uiAppearance": "dark" }],
    ["the old design", { "rakazo.uiDesign": "classic" }],
    [
      "the old design with its look",
      {
        ...themes,
        "rakazo.uiDesign": "classic",
        "rakazo.uiAppearance": "light",
        "rakazo.uiGlass": "on",
      },
    ],
    [
      "glass in the dark",
      { "rakazo.uiDesign": "home", "rakazo.uiAppearance.home": "dark", "rakazo.uiGlass": "on" },
    ],
    ["following the system", { "rakazo.uiAppearance.home": "system" }],
    [
      "values it does not know",
      {
        "rakazo.uiDesign": "x",
        "rakazo.uiAppearance.home": "x",
        "rakazo.uiColorTheme.home": "toString",
        "rakazo.uiGlass": "x",
      },
    ],
    ["the desktop app", { ...themes, "rakazo.uiDesign": "home", "rakazo.uiGlass": "on" }, true],
  ];

  for (const systemLight of [true, false])
    it.each(cases)(
      `with %s, system light ${systemLight}`,
      async (_name, saved, desktop = false) => {
        const media = { matches: systemLight, addEventListener: () => undefined };
        vi.stubGlobal("localStorage", { getItem: (key: string) => saved[key] ?? null });
        vi.stubGlobal("window", {
          addEventListener: () => undefined,
          matchMedia: () => media,
          ...(desktop ? { rakazoDesktop: {} } : {}),
        });
        const { uiAppearancePreference, readSystemAppearance } = await import("./ui-appearance");
        const { uiColorThemePreference } = await import("./ui-color-theme");
        const { uiDesignPreference, uiGlassPreference } = await import("./ui-design");
        const preference = uiAppearancePreference.get();
        const design = uiDesignPreference.get();
        expect(runScript({ saved, systemLight, desktop }).root.dataset).toEqual({
          design,
          glass: design === "home" && uiGlassPreference.get() ? "on" : "off",
          theme: preference === "system" ? readSystemAppearance() : preference,
          colorTheme: uiColorThemePreference.get(),
        });
      },
    );
});
