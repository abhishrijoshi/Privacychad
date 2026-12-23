// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { uiAppearancePreference } from "../../lib/preferences/ui-appearance";
import { uiColorThemePreference } from "../../lib/preferences/ui-color-theme";
import {
  DEFAULT_LOOK,
  uiDesignPreference,
  uiGlassPreference,
} from "../../lib/preferences/ui-design";
import { LookSettings } from "./LookSettings";

let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  uiDesignPreference.set("home");
  uiColorThemePreference.set(DEFAULT_LOOK.theme);
  uiAppearancePreference.set(DEFAULT_LOOK.appearance);
  uiGlassPreference.set(DEFAULT_LOOK.glass);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  localStorage.clear();
});

const find = (testId: string) => container.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const press = (testId: string) => act(async () => find(testId)!.click());
const chosen = () =>
  [...container.querySelectorAll('[data-testid^="ui-look-"][aria-pressed="true"]')].map(
    (item) => item.textContent,
  );

it("sets theme, light or dark and glass together, and shows a look only while all three match", async () => {
  await act(async () => root.render(<LookSettings />));
  expect(chosen()).toEqual(["Green"]);

  await press("ui-look-blackGlass");
  expect(chosen()).toEqual(["Black glass green"]);
  expect([
    uiColorThemePreference.get(),
    uiAppearancePreference.get(),
    uiGlassPreference.get(),
  ]).toEqual(["green", "dark", true]);

  await press("ui-look-blackGlass");
  expect(chosen()).toEqual(["Black glass green"]);

  await press("ui-glass-switch");
  expect(uiGlassPreference.get()).toBe(false);
  expect(chosen()).toEqual([]);
  await press("ui-glass-switch");
  await press("ui-color-theme-forest");
  expect(uiGlassPreference.get()).toBe(true);
  expect(chosen()).toEqual([]);
});

it("goes back to the old look, which offers only the way forward again", async () => {
  await act(async () => root.render(<LookSettings />));
  await press("ui-design-switch");
  expect(uiDesignPreference.get()).toBe("classic");
  expect(find("ui-look-select")).toBeNull();
  expect(find("ui-glass-switch")).toBeNull();
  expect(find("ui-appearance-select")).not.toBeNull();
  expect(find("ui-color-theme-select")).not.toBeNull();

  await press("ui-design-switch");
  expect(uiDesignPreference.get()).toBe("home");
  expect(chosen()).toEqual(["Green"]);
});

it("adds nothing in the desktop app", async () => {
  uiDesignPreference.set("classic");
  vi.stubGlobal("rakazoDesktop", {});
  await act(async () => root.render(<LookSettings />));
  expect(find("ui-color-theme-select")).not.toBeNull();
  expect(find("ui-design-switch")).toBeNull();
  vi.unstubAllGlobals();
});
