// @vitest-environment jsdom
import { WAITING_FEATURES } from "@rakazo/contracts";
import { useNavigationContainerRef } from "expo-router";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";
import { useOpenChatRestore } from "../navigation/open-chat";
import { allAccounts, useAllAccounts } from "./all-accounts";

const addListener = vi.fn(() => () => {});
vi.mock("expo-router/react-navigation", () => ({ CommonActions: { reset: vi.fn() } }));
vi.mock("../api/api", () => ({ selectedSpaceId: () => "space-a" }));

let shownTogether: boolean;
function App() {
  shownTogether = useAllAccounts();
  useOpenChatRestore(true, true);
  return null;
}

async function open() {
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(App)));
  await act(async () => root.unmount());
}

it("starts on the first screen with one account until the owner chooses otherwise", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(useNavigationContainerRef).mockReturnValue({
    addListener,
    getRootState: () => undefined,
  } as unknown as ReturnType<typeof useNavigationContainerRef>);
  await allAccounts.set(true);
  await open();
  expect(shownTogether).toBe(false);
  expect(addListener).not.toHaveBeenCalled();

  WAITING_FEATURES.delete("all_accounts_inbox");
  onTestFinished(() => void WAITING_FEATURES.add("all_accounts_inbox"));
  WAITING_FEATURES.delete("reopen_last_chat");
  onTestFinished(() => void WAITING_FEATURES.add("reopen_last_chat"));
  await open();
  expect(shownTogether).toBe(true);
  expect(addListener).toHaveBeenCalled();
});
