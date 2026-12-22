import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  offerSelfHostedSupportOnce,
  resetSelfHostedSupportForTests,
  selfHosted,
  selfHostedSupportOffered,
} from "./self-hosted-support";

const store = new Map<string, string>();
const fail = vi.hoisted(() => ({ read: false }));
const native = vi.hoisted(() => ({
  apiBase: "https://chat.example.test",
  alert: vi.fn(),
  openUrl: vi.fn(async (_url: string) => undefined),
}));

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(async (key: string) => {
    if (fail.read) throw new Error("keychain locked");
    return store.get(key) ?? null;
  }),
  setItemAsync: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
}));
vi.mock("react-native", () => ({ Alert: { alert: native.alert } }));
vi.mock("../api/api", () => ({ currentApiBase: () => native.apiBase }));
vi.mock("../api/endpoint", () => ({
  usesCustomApiBase: (url: string) => url !== "https://app.example.test",
}));
vi.mock("../platform/open-url", () => ({ openExternalUrl: native.openUrl }));

describe("self-hosted support offer", () => {
  beforeEach(() => {
    store.clear();
    native.alert.mockClear();
    native.openUrl.mockClear();
    native.apiBase = "https://chat.example.test";
    fail.read = false;
    resetSelfHostedSupportForTests();
  });

  it("asks nothing while privacychad has no support pages", async () => {
    expect(selfHostedSupportOffered()).toBe(false);
    await expect(offerSelfHostedSupportOnce(() => true)).resolves.toBe(false);
    expect(native.alert).not.toHaveBeenCalled();
    expect(native.openUrl).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });

  it("never asks on the hosted server", async () => {
    native.apiBase = "https://app.example.test";
    await offerSelfHostedSupportOnce(() => true);
    expect(native.alert).not.toHaveBeenCalled();
    expect(selfHosted()).toBe(false);
  });
});
