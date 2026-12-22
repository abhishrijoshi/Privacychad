// @vitest-environment jsdom

import { cancelModelOAuthAttempt, finishModelOAuthAttempt } from "@rakazo/core";
import { deferred } from "@rakazo/core/test-async";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { rpc as apiRpc } from "../api/api";
import type { MobileModel } from "../api/mobile-types";
import { useSubscriptionSignIn } from "./use-subscription-sign-in";

vi.mock("expo-clipboard", () => ({ setStringAsync: vi.fn(async () => true) }));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("../native/analytics-surface", () => ({ analyticsClient: () => ({ surface: "android" }) }));
vi.mock("../platform/open-url", () => ({ openProviderPage: vi.fn(async () => false) }));
vi.mock("../api/user-error", () => ({
  errorText: (_error: unknown, fallback: string) => fallback,
}));
const waitForModelOAuth = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../models/model-auth", () => ({
  cancelModelOAuthAttempt,
  finishModelOAuthAttempt,
  waitForModelOAuth,
}));

const submitted = deferred<{ ok: true }>();
const calls: string[] = [];
const rpc = vi.fn(async (method: string, params: unknown) => {
  calls.push(method);
  if (method === "models/beginOAuth") {
    return {
      mode: "auth-url",
      loginId: "login",
      provider: "subscription",
      verificationUri: "https://example.test/oauth/authorize",
      expiresInSeconds: 900,
    };
  }
  if (method === "models/submitOAuthCode") {
    expect(params).toEqual({ loginId: "login", code: "pasted-code" });
    return submitted.promise;
  }
  if (method === "models/finishOAuth") return { id: "credential", modelId: "model" };
  return { ok: true };
}) as unknown as typeof apiRpc;

const selected = {
  id: "model",
  provider: "subscription",
  providerName: "Subscription",
  thinkingLevels: [],
} as unknown as MobileModel;
const publishFeedback = vi.fn();
let latest: ReturnType<typeof useSubscriptionSignIn>;
let root: Root;
let host: HTMLDivElement;

function Harness() {
  latest = useSubscriptionSignIn({
    rpc,
    selected,
    thinkingLevel: null,
    makeDefault: false,
    scope: "user" as never,
    credentialIdRef: { current: null },
    setCredentialId: vi.fn(),
    modelId: "model",
    load: vi.fn(async () => undefined),
    finishConnecting: vi.fn(async () => true),
    publishFeedback,
    clearFeedback: vi.fn(),
  });
  return null;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement(Harness)));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("keeps a pasted code in view and says it is connecting, so one press sends it once", async () => {
  await act(async () => {
    await latest.startSubscriptionSignIn();
  });
  act(() => latest.setPasteCode(" pasted-code "));
  await act(async () => {
    void latest.submitOAuthCode();
  });
  expect(latest.codeSubmitting).toBe(true);
  expect(latest.pasteCode).toBe(" pasted-code ");
  await act(async () => {
    void latest.submitOAuthCode();
  });
  expect(calls.filter((call) => call === "models/submitOAuthCode")).toHaveLength(1);
  await act(async () => {
    submitted.resolve({ ok: true });
  });
  expect(calls).toContain("models/finishOAuth");
  expect(latest.codeSubmitting).toBe(false);
  expect(latest.pasteCode).toBe("");
  expect(latest.oauth).toBeNull();
  expect(publishFeedback).not.toHaveBeenCalledWith(
    "connection",
    expect.objectContaining({ error: expect.anything() }),
  );
});
