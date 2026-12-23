// @vitest-environment jsdom
import { flush } from "@rakazo/core/test-async";
import * as SecureStore from "expo-secure-store";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../api/api", () => ({
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => "space-fixture",
  captureApiRequestContext: async () => ({ apiBase: "https://app.example.test", headers: {} }),
  rpc: state.rpc,
}));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../platform/app-foreground", () => ({
  isForegroundState: () => true,
  subscribeAppState: () => () => {},
}));

const items = Array.from({ length: 6 }, (_, index) => ({
  id: `n${index}`,
  title: `Line ${index}`,
}));
let labs: string[];
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetModules();
  labs = ["news"];
  state.rpc
    .mockReset()
    .mockImplementation(async (procedure: string) => (procedure === "me" ? { labs } : { items }));
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function open() {
  const { useHomeNews } = await import("./news-lines");
  function Lines() {
    const { state: shown, lines } = useHomeNews();
    return <p>{[shown, ...lines.map((line) => line.title)].join("|")}</p>;
  }
  await act(async () => root.render(<Lines />));
  await act(flush);
}

const newsCalls = () => state.rpc.mock.calls.filter(([procedure]) => procedure === "home/news");

it("asks for no news while it is off in Labs", async () => {
  labs = [];
  await SecureStore.setItemAsync("rakazo.homeNewsPlace", "Springfield");
  await open();
  expect(newsCalls()).toEqual([]);
});

it("asks for no news until a town is typed", async () => {
  await open();
  expect(newsCalls()).toEqual([]);
  const { newsPlacePreference } = await import("./news-place");
  await act(async () => void (await newsPlacePreference.set("Springfield")));
  await act(flush);
  expect(newsCalls()).toEqual([["home/news", { place: "Springfield" }, expect.anything()]]);
});

it("shows the next three lines on the next opening", async () => {
  await SecureStore.setItemAsync("rakazo.homeNewsPlace", "Springfield");
  await SecureStore.setItemAsync("rakazo.homeNewsOpening", "1");
  await open();
  expect(container.textContent).toBe("ready|Line 0|Line 1|Line 2");
  await act(async () => root.unmount());
  root = createRoot(container);
  vi.resetModules();
  await open();
  expect(container.textContent).toBe("ready|Line 3|Line 4|Line 5");
});

it("reports a server without news as failed, with no lines", async () => {
  await SecureStore.setItemAsync("rakazo.homeNewsPlace", "Springfield");
  state.rpc.mockReset().mockImplementation(async (procedure: string) => {
    if (procedure === "me") return { labs };
    throw new Error("Not found");
  });
  await open();
  expect(container.textContent).toBe("failed");
});
