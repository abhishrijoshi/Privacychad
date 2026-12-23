// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const platform = { OS: "android", Version: 35 };
const store = new Map<string, string>();

vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => store.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void store.set(key, value),
}));
vi.mock("react-native", () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Platform: platform,
    Appearance: {
      getColorScheme: () => "light",
      setColorScheme: () => undefined,
      addChangeListener: () => ({ remove: () => undefined }),
    },
    AccessibilityInfo: {},
    I18nManager: { isRTL: false },
    ScrollView: Box,
    View: Box,
    Text: Box,
    StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  };
});
vi.mock("../layout/side-insets", () => ({ useSideInsets: () => ({}) }));
vi.mock("../../components/ui/row-accessories", () => ({ Checkmark: () => null }));
vi.mock("../../components/settings/look-card", () => ({
  LookCard: (props: { label: string; chosen: boolean; onPress: () => void }) => (
    <button type="button" aria-pressed={props.chosen} onClick={props.onPress}>
      {props.label}
    </button>
  ),
}));
vi.mock("../../components/native/native-segmented-control", () => ({
  NativeSegmentedControl: ({ value }: { value: string }) => <output>{value}</output>,
}));
vi.mock("../../components/settings/settings-group", () => ({
  SettingsGroup: ({ children }: { children?: ReactNode }) => <section>{children}</section>,
  SettingsLabel: ({ children }: { children: string }) => <h2>{children}</h2>,
  SettingsRow: (props: { title: string; detail?: string; onPress?: () => void }) =>
    props.onPress ? (
      <button type="button" onClick={props.onPress}>
        {props.title}
      </button>
    ) : (
      <p>
        {props.title}: {props.detail}
      </p>
    ),
  SettingsSwitch: (props: {
    label: string;
    value: boolean;
    onChange: (value: boolean) => void;
  }) => (
    <input
      type="checkbox"
      aria-label={props.label}
      checked={props.value}
      onChange={() => props.onChange(!props.value)}
    />
  ),
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetModules();
  store.clear();
  platform.OS = "android";
  platform.Version = 35;
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
});

async function open() {
  const { loadAppearancePreference } = await import("./appearance");
  await loadAppearancePreference();
  const { default: Theme } = await import("../../app/(settings)/theme");
  await act(async () => root.render(<Theme />));
}
const buttons = () => [...container.querySelectorAll("button")];
const glass = () => container.querySelector<HTMLInputElement>('input[aria-label="Glass"]');
const press = (name: string) =>
  act(async () =>
    buttons()
      .find((button) => button.textContent === name)!
      .click(),
  );
const chosen = () =>
  buttons()
    .filter((button) => button.getAttribute("aria-pressed") === "true")
    .map((button) => button.textContent);

it("shows a look as chosen only while its theme, dark and glass all match", async () => {
  await open();
  expect(chosen()).toEqual(["Green"]);
  await press("Black glass green");
  expect(chosen()).toEqual(["Black glass green"]);
  expect(container.querySelector("output")?.textContent).toBe("dark");
  expect(glass()?.checked).toBe(true);
  await act(async () => glass()!.click());
  expect(chosen()).toEqual([]);
});

it("goes to the old look and back", async () => {
  await open();
  await press("Use the old look");
  expect(glass()).toBeNull();
  expect(chosen()).toEqual([]);
  expect(buttons().map((button) => button.textContent)).toContain("Forest");
  await press("Try the new look");
  expect(chosen()).toEqual(["Green"]);
});

it("says why there is no glass on a phone that can't draw it", async () => {
  platform.Version = 30;
  await open();
  expect(glass()).toBeNull();
  expect(container.textContent).toContain("Glass: Needs Android 12 or newer");
});

it("offers only the themes on iOS", async () => {
  platform.OS = "ios";
  await open();
  expect(buttons().map((button) => button.textContent)).toEqual([
    "Default",
    "Green",
    "Midnight",
    "Paper",
    "High contrast",
    "Forest",
  ]);
});
