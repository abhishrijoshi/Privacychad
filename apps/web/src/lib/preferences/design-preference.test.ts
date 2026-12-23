// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
  document.documentElement.removeAttribute("data-theme");
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});

async function app() {
  const { uiAppearancePreference } = await import("./ui-appearance");
  const { uiColorThemePreference } = await import("./ui-color-theme");
  const { uiDesignPreference } = await import("./ui-design");
  return {
    design: uiDesignPreference,
    appearance: uiAppearancePreference,
    theme: uiColorThemePreference,
    look: () => [
      uiDesignPreference.get(),
      uiColorThemePreference.get(),
      uiAppearancePreference.get(),
    ],
  };
}

it("gives each design its own theme and light or dark, and repaints on a switch", async () => {
  localStorage.setItem("rakazo.uiAppearance", "dark");
  localStorage.setItem("rakazo.uiColorTheme", "paper");
  const { design, appearance, theme, look } = await app();
  expect(look()).toEqual(["home", "green", "light"]);

  design.set("classic");
  expect(look()).toEqual(["classic", "paper", "dark"]);
  expect(document.documentElement.dataset).toMatchObject({ theme: "dark", colorTheme: "paper" });

  theme.set("forest");
  design.set("home");
  expect(look()).toEqual(["home", "green", "light"]);
  expect(document.documentElement.dataset).toMatchObject({ theme: "light", colorTheme: "green" });

  appearance.set("dark");
  design.set("classic");
  expect(look()).toEqual(["classic", "forest", "dark"]);
  expect(localStorage.getItem("rakazo.uiColorTheme")).toBe("forest");
  expect(localStorage.getItem("rakazo.uiAppearance.home")).toBe("dark");
});

it("follows a design or theme picked in another tab", async () => {
  const { look, theme } = await app();
  expect(look()).toEqual(["home", "green", "light"]);
  const heard = vi.fn();
  theme.subscribe(heard);
  const fromOtherTab = (key: string, value: string) => {
    localStorage.setItem(key, value);
    window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }));
  };

  fromOtherTab("rakazo.uiColorTheme.home", "midnight");
  expect(look()).toEqual(["home", "midnight", "light"]);
  fromOtherTab("rakazo.uiColorTheme", "contrast");
  expect(look()).toEqual(["home", "midnight", "light"]);
  heard.mockClear();
  fromOtherTab("rakazo.uiDesign", "classic");
  expect(heard).toHaveBeenCalled();
  expect(look()).toEqual(["classic", "contrast", "system"]);
  expect(document.documentElement.dataset.colorTheme).toBe("contrast");
});

it("keeps the desktop app on the old design and its look", async () => {
  vi.stubGlobal("rakazoDesktop", {});
  localStorage.setItem("rakazo.uiDesign", "home");
  localStorage.setItem("rakazo.uiColorTheme", "paper");
  const { look } = await app();
  expect(look()).toEqual(["classic", "paper", "system"]);
});
