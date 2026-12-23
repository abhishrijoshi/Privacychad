import { deferred } from "@rakazo/core/test-async";
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
const schemeListeners = new Set<(event: { colorScheme: "light" | "dark" | null }) => void>();
let colorScheme: "light" | "dark" | null = "dark";
let colorSchemeOverride: "light" | "dark" | null = null;
const platform = { OS: "ios", Version: 35 };
let storageLocked = false;

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(async (key: string) => {
    if (storageLocked) throw new Error("locked");
    return store.get(key) ?? null;
  }),
  setItemAsync: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
}));

vi.mock("react-native", () => ({
  Platform: platform,
  Appearance: {
    getColorScheme: () => colorSchemeOverride ?? colorScheme,
    setColorScheme: (scheme: "light" | "dark" | "unspecified") => {
      colorSchemeOverride = scheme === "unspecified" ? null : scheme;
    },
    addChangeListener: (listener: (event: { colorScheme: "light" | "dark" | null }) => void) => {
      schemeListeners.add(listener);
      return {
        remove() {
          schemeListeners.delete(listener);
        },
      };
    },
  },
}));

describe("mobile appearance", () => {
  beforeEach(() => {
    store.clear();
    schemeListeners.clear();
    colorScheme = "dark";
    colorSchemeOverride = null;
    platform.OS = "ios";
    storageLocked = false;
    vi.resetModules();
  });

  it("defaults to system and resolves light or dark from the scheme", async () => {
    const { getCachedAppearancePreference, resolveMobileAppearance, setAppearancePreference } =
      await import("./appearance");
    expect(getCachedAppearancePreference()).toBe("system");
    expect(resolveMobileAppearance("system", "light")).toBe("light");
    expect(resolveMobileAppearance("system", "dark")).toBe("dark");
    await setAppearancePreference("light");
    expect(getCachedAppearancePreference()).toBe("light");
    expect(resolveMobileAppearance("light", "dark")).toBe("light");
    await setAppearancePreference("system");
  });

  it("overrides the native scheme for an explicit choice and hands it back for System", async () => {
    const { UI_APPEARANCE_STORAGE_KEY } = await import("@rakazo/ui-tokens");
    const { loadAppearancePreference, resolveMobileAppearance, setAppearancePreference } =
      await import("./appearance");
    colorScheme = "light";

    await setAppearancePreference("dark");
    expect(colorSchemeOverride).toBe("dark");

    await setAppearancePreference("system");
    expect(colorSchemeOverride).toBeNull();
    expect(resolveMobileAppearance()).toBe("light");

    store.set(UI_APPEARANCE_STORAGE_KEY, "light");
    colorScheme = "dark";
    await loadAppearancePreference();
    expect(colorSchemeOverride).toBe("light");
  });

  it("notifies mounted navigation when the saved preference loads", async () => {
    const { UI_APPEARANCE_STORAGE_KEY, lightTokens } = await import("@rakazo/ui-tokens");
    const { loadAppearancePreference, mobileTokens, subscribeAppearance } = await import(
      "./appearance"
    );
    store.set(UI_APPEARANCE_STORAGE_KEY, "light");
    const listener = vi.fn();
    subscribeAppearance(listener);

    await loadAppearancePreference();

    expect(listener).toHaveBeenCalledOnce();
    const { themedTokens } = await import("@rakazo/ui-tokens/themes");
    expect(mobileTokens()).toEqual(themedTokens(lightTokens, "default", "light"));
  });

  it("notifies subscribers when the OS scheme flips under System preference", async () => {
    const { resolveMobileAppearance, subscribeAppearance } = await import("./appearance");
    const listener = vi.fn();
    subscribeAppearance(listener);

    expect(resolveMobileAppearance()).toBe("dark");
    colorScheme = "light";
    for (const notify of schemeListeners) notify({ colorScheme: "light" });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(resolveMobileAppearance()).toBe("light");
  });

  it("flips user bubble tokens when appearance switches with an existing preference", async () => {
    const { mobileTokens, setAppearancePreference, subscribeAppearance } = await import(
      "./appearance"
    );
    const listener = vi.fn();
    subscribeAppearance(listener);

    await setAppearancePreference("dark");
    const darkBubble = mobileTokens().secondary;
    const darkInk = mobileTokens().secondaryForeground;

    listener.mockClear();
    await setAppearancePreference("light");
    expect(listener).toHaveBeenCalledOnce();
    expect(mobileTokens().secondary).not.toBe(darkBubble);
    expect(mobileTokens().secondaryForeground).not.toBe(darkInk);
    expect(mobileTokens().secondary).not.toBe(mobileTokens().primary);
  });

  it("keeps the latest native scheme and stored preference when writes overlap", async () => {
    const { UI_APPEARANCE_STORAGE_KEY } = await import("@rakazo/ui-tokens");
    const { setItemAsync } = await import("expo-secure-store");
    const { getCachedAppearancePreference, setAppearancePreference } = await import("./appearance");
    const firstWrite = deferred();
    let writes = 0;
    vi.mocked(setItemAsync).mockImplementation(async (key: string, value: string) => {
      writes += 1;
      if (writes === 1) await firstWrite.promise;
      store.set(key, value);
    });

    try {
      const first = setAppearancePreference("light");
      const second = setAppearancePreference("dark");
      expect(getCachedAppearancePreference()).toBe("dark");
      expect(colorSchemeOverride).toBe("dark");

      firstWrite.resolve();
      await Promise.all([first, second]);

      expect(colorSchemeOverride).toBe("dark");
      expect(getCachedAppearancePreference()).toBe("dark");
      expect(store.get(UI_APPEARANCE_STORAGE_KEY)).toBe("dark");
    } finally {
      vi.mocked(setItemAsync).mockImplementation(async (key: string, value: string) => {
        store.set(key, value);
      });
    }
  });
});

describe("the two designs on Android", () => {
  beforeEach(() => {
    store.clear();
    schemeListeners.clear();
    colorScheme = "dark";
    colorSchemeOverride = null;
    platform.OS = "android";
    storageLocked = false;
    vi.resetModules();
  });

  async function app() {
    const appearance = await import("./appearance");
    const { designPreference, glassPreference } = await import("./design");
    const look = () => ({
      design: designPreference.get(),
      theme: appearance.getCachedColorTheme(),
      appearance: appearance.getCachedAppearancePreference(),
      glass: glassPreference.get(),
    });
    return { ...appearance, designPreference, glassPreference, look };
  }

  /** What the next launch shows: fresh modules, the same storage. */
  async function relaunch() {
    vi.resetModules();
    const next = await app();
    await next.loadAppearancePreference();
    return next;
  }

  it("opens in Green, light, without glass, whatever the phone's own scheme is", async () => {
    const { look, loadAppearancePreference, resolveMobileAppearance } = await app();
    await loadAppearancePreference();
    expect(look()).toEqual({ design: "home", theme: "green", appearance: "light", glass: false });
    expect(resolveMobileAppearance()).toBe("light");
    expect(colorSchemeOverride).toBe("light");
  });

  it("keeps the old design's saved look apart from the new one's", async () => {
    store.set("rakazo.uiAppearance", "dark");
    store.set("rakazo.uiColorTheme", "paper");
    const { look, loadAppearancePreference, setColorTheme, setDesign, setAppearancePreference } =
      await app();
    await loadAppearancePreference();
    expect(look()).toMatchObject({ design: "home", theme: "green", appearance: "light" });

    await setColorTheme("midnight");
    await setAppearancePreference("system");
    await setDesign("classic");
    expect(look()).toMatchObject({ design: "classic", theme: "paper", appearance: "dark" });

    await setAppearancePreference("light");
    await setDesign("home");
    expect(look()).toMatchObject({ design: "home", theme: "midnight", appearance: "system" });
    await setDesign("classic");
    expect(look()).toMatchObject({ design: "classic", theme: "paper", appearance: "light" });

    const next = await relaunch();
    expect(next.look()).toMatchObject({ design: "classic", theme: "paper", appearance: "light" });
    await next.setDesign("home");
    expect(next.look()).toMatchObject({ theme: "midnight", appearance: "system" });
  });

  it("never shows one design in the other's colours while switching", async () => {
    store.set("rakazo.uiAppearance", "dark");
    const { look, loadAppearancePreference, setDesign, designPreference } = await app();
    await loadAppearancePreference();
    const seen: unknown[] = [];
    designPreference.subscribe(() => seen.push(look()));
    const switching = setDesign("classic");
    expect(look()).toMatchObject({ design: "home", theme: "green", appearance: "light" });
    await switching;
    expect(seen).toEqual([
      { design: "classic", theme: "default", appearance: "dark", glass: false },
    ]);
  });

  it("stays put when someone changes their mind before the other look is read", async () => {
    const { look, loadAppearancePreference, setDesign } = await app();
    await loadAppearancePreference();
    await Promise.all([setDesign("classic"), setDesign("home")]);
    expect(look()).toMatchObject({ design: "home", theme: "green", appearance: "light" });
  });

  it("sets and remembers a ready-made look and glass", async () => {
    const { READY_LOOKS, readyLook } = await import("./design");
    const shown = () => {
      const { theme, appearance, glass } = look();
      return readyLook(theme, appearance, glass);
    };
    const { look, loadAppearancePreference, setLook, setDesign, glassPreference, setColorTheme } =
      await app();
    await loadAppearancePreference();
    expect(shown()).toBe("green");
    await setLook(READY_LOOKS.blackGlass);
    expect(shown()).toBe("blackGlass");
    expect(look()).toEqual({ design: "home", theme: "green", appearance: "dark", glass: true });
    expect(colorSchemeOverride).toBe("dark");
    await setDesign("classic");
    await setDesign("home");
    expect((await relaunch()).look()).toEqual({
      design: "home",
      theme: "green",
      appearance: "dark",
      glass: true,
    });

    await glassPreference.set(false);
    expect(shown()).toBeNull();
    await setColorTheme("forest");
    await glassPreference.set(true);
    expect((await relaunch()).look()).toMatchObject({ theme: "forest", glass: true });
  });

  it("falls back to the default look when storage can't be read, and keeps picks made since", async () => {
    storageLocked = true;
    const { look, loadAppearancePreference, setColorTheme, setDesign } = await app();
    await loadAppearancePreference();
    expect(look()).toEqual({ design: "home", theme: "green", appearance: "light", glass: false });
    await setColorTheme("contrast");
    await loadAppearancePreference();
    expect(look()).toMatchObject({ theme: "contrast" });
    await setDesign("classic");
    expect(look()).toMatchObject({ design: "classic", theme: "default", appearance: "system" });
    await setDesign("home");
    expect(look()).toMatchObject({ theme: "contrast", appearance: "light" });
  });

  it("has nothing to switch to on iOS", async () => {
    platform.OS = "ios";
    store.set("rakazo.uiDesign", "home");
    const { look, loadAppearancePreference, setDesign } = await app();
    await loadAppearancePreference();
    await setDesign("home");
    expect(look()).toMatchObject({ design: "classic", theme: "default", appearance: "system" });
  });
});
