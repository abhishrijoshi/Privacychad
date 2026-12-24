// @vitest-environment jsdom

import { router } from "expo-router";
import type { ReactNode } from "react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ credentials: [] as unknown[], open: vi.fn() }));

vi.mock("../../../lib/query/query", () => ({ rpcQuery: (proc: string) => ({ proc }) }));
vi.mock("../../../lib/query/screen-query", () => ({
  useScreenQuery: ({ proc }: { proc: string }) => ({
    data: proc === "models/credentials" ? mocks.credentials : [],
    refetch: async () => undefined,
  }),
}));
vi.mock("../../../lib/models/model-connection-request", () => ({
  openModelConnection: mocks.open,
}));
vi.mock("../../../lib/query/settings-target", () => ({ ACCOUNT_SETTINGS: { kind: "account" } }));
vi.mock("react-native", () => ({
  StyleSheet: { create: <T,>(styles: T) => styles },
  View: ({ children }: { children: ReactNode }) => createElement("div", {}, children),
}));
vi.mock("../ui", () => ({
  HomeButton: ({ label, onPress }: { label: string; onPress: () => void }) =>
    createElement("button", { type: "button", onClick: onPress }, label),
  HomeCard: ({ children }: { children: ReactNode }) => createElement("section", {}, children),
  HomeText: ({ children }: { children: ReactNode }) => createElement("p", {}, children),
}));

import { SignInNotice } from "./SignInNotice";

const DAY = 24 * 60 * 60_000;
const connection = (id: string, more: object) => ({
  id,
  provider: "anthropic",
  authKind: "oauth",
  label: id,
  ...more,
});
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;

async function show() {
  root = createRoot(host);
  await act(async () => root.render(<SignInNotice />));
}
function press(label: string) {
  const button = [...host.querySelectorAll("button")].find((item) => item.textContent === label);
  return act(async () => button!.click());
}

beforeEach(() => {
  host = document.createElement("div");
  mocks.open.mockReset().mockReturnValue("request-1");
});
afterEach(() => act(async () => root.unmount()));

it("warns before a sign-in ends, opens that connection, and stays closed once dismissed", async () => {
  mocks.credentials = [
    connection("near", { signInExpiresAt: new Date(Date.now() + 2.5 * DAY).toISOString() }),
  ];
  await show();
  await vi.waitFor(() => expect(host.textContent).toContain("sign-in ends in 2 days."));
  await press("Sign in again");
  expect(mocks.open).toHaveBeenCalledWith(expect.objectContaining({ credentialId: "near" }));
  expect(router.push).toHaveBeenCalledWith({
    pathname: "/model-connection",
    params: { requestId: "request-1" },
  });
  await press("Dismiss");
  expect(host.textContent).toBe("");
  // Opening Today or a chat again does not bring it back.
  await act(async () => root.unmount());
  await show();
  expect(host.textContent).toBe("");
});

it("says a sign-in expired, even after its earlier warning was dismissed", async () => {
  mocks.credentials = [connection("near", { reconnectRequired: true })];
  await show();
  await vi.waitFor(() => expect(host.textContent).toContain("sign-in expired."));
});

it("shows nothing while every sign-in works", async () => {
  mocks.credentials = [connection("near", {})];
  await show();
  expect(host.textContent).toBe("");
});
