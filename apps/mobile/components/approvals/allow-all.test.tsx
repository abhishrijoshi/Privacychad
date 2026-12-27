// @vitest-environment jsdom

import type { AskBlock } from "@rakazo/core";
import { offersAllowAll } from "@rakazo/core";
import { deferred } from "@rakazo/core/test-async";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  alert: vi.fn(),
  appState: { change: (_state: string): void => undefined, current: "active" },
}));
vi.mock("../../lib/api/api", () => ({
  rpc: mocks.rpc,
  captureApiRequestContext: async () => ({
    apiBase: "https://app.example.test",
    sessionGeneration: 1,
    headers: { "x-rakazo-space-id": "space-1" },
  }),
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => "space-1",
  isServerReachable: () => true,
  subscribeServerReachable: () => () => undefined,
}));
vi.mock("../../lib/api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../../lib/native/native", () => ({ native: {}, useMobileTokens: () => ({}) }));
vi.mock("../native/native-symbol", () => ({ NativeSymbol: () => null }));
vi.mock("../native/native-action-button", async () => {
  const { createElement } = await import("react");
  return {
    NativeActionButton: (props: {
      label: string;
      accessibilityLabel?: string;
      disabled?: boolean;
      busy?: boolean;
      onPress: () => void;
    }) =>
      createElement(
        "button",
        {
          "aria-label": props.accessibilityLabel,
          disabled: props.disabled || props.busy,
          onClick: props.onPress,
        },
        props.label,
      ),
  };
});
vi.mock("../settings/settings-group", async () => {
  const { createElement } = await import("react");
  return {
    SettingsRow: (props: { title: string; detail: string; trailing: ReactNode }) =>
      createElement("div", {}, props.title, props.detail, props.trailing),
    SettingsSwitch: (props: {
      label: string;
      detail: string;
      value: boolean;
      disabled?: boolean;
      onChange: (value: boolean) => void;
    }) =>
      createElement(
        "div",
        {},
        props.label,
        props.detail,
        createElement(
          "button",
          {
            role: "switch",
            disabled: props.disabled,
            onClick: () => props.onChange(!props.value),
          },
          String(props.value),
        ),
      ),
  };
});
vi.mock("../cards/ThreadCard", async () => {
  const { createElement } = await import("react");
  const box = ({ children }: { children?: ReactNode }) => createElement("div", {}, children);
  return { ThreadCard: box, ThreadCardActions: box };
});
vi.mock("../../lib/platform/open-url", () => ({ openExternalUrl: vi.fn() }));
vi.mock("../../lib/home/use-home-look", () => ({ useHomePalette: () => ({}) }));
vi.mock("../home/ui", async () => {
  const { createElement } = await import("react");
  const box = ({ children }: { children?: ReactNode }) => createElement("div", {}, children);
  return {
    HomeButton: (props: {
      label: string;
      accessibilityHint?: string;
      disabled?: boolean;
      busy?: boolean;
      onPress: () => void;
    }) =>
      createElement(
        "button",
        {
          title: props.accessibilityHint,
          disabled: props.disabled || props.busy,
          onClick: props.onPress,
        },
        props.label,
      ),
    HomeCard: box,
    HomeText: box,
    useGlassEdge: () => undefined,
  };
});
vi.mock("react-native", async () => {
  const { createElement } = await import("react");
  const box = ({ children }: { children?: ReactNode }) => createElement("div", {}, children);
  return {
    ActivityIndicator: () => null,
    Alert: { alert: mocks.alert },
    AppState: {
      get currentState() {
        return mocks.appState.current;
      },
      addEventListener: (_: string, listener: (state: string) => void) => {
        mocks.appState.change = listener;
        return { remove: () => undefined };
      },
    },
    Pressable: box,
    StyleSheet: { create: <T,>(styles: T) => styles },
    Text: box,
    TextInput: () => null,
    View: box,
  };
});

import { queryClient } from "../../lib/query/query";
import { AskActions } from "../cards/AskActions";
import { OutgoingDraftCard } from "../cards/OutgoingDraftCard";
import { HomeAllowAllButton, HomeAllowAllStrips } from "../home/approvals/HomeAllowAll";
import { AllowAllCardStatus, AllowAllSwitch, useAllowAllSettingsRows } from "./allow-all";

const HOUR = 3_600_000;
const LABEL = "Allow all for 8 hours";
const NOTE = "Only for this agent. Payments, deletes and server commands still ask.";
const off = { active: false, until: null, remainingMs: 0 };
const agent = (remainingMs = 8 * HOUR, botId = "bot-1", name = "Ada") => ({
  botId,
  name,
  remainingMs,
});
const SettingsRows = () => useAllowAllSettingsRows();
const block: AskBlock = {
  kind: "ask",
  text: "Allow Update a page?",
  status: "pending",
  approvalEffectId: "effect-1",
  approvalBotId: "bot-1",
  allowAll: true,
  actions: [
    { id: "allow", label: "Allow once" },
    { id: "deny", label: "Deny" },
  ],
};

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let server: Record<"list" | "start" | "stop", (input?: unknown) => Promise<unknown>>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.clearAllMocks();
  queryClient.clear();
  mocks.appState.current = "active";
  server = { list: async () => [], start: async () => agent(), stop: async () => off };
  mocks.rpc.mockImplementation((proc: string, input: unknown) =>
    server[proc.replace("allowAll/", "") as keyof typeof server](input),
  );
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = (ms = 5) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
async function show(node: ReactNode) {
  await act(async () => root.render(node));
  await settle();
}
const card = (shown: AskBlock, onAnswer: (answer: unknown) => Promise<void>) =>
  show(
    <>
      <AskActions
        actions={shown.actions!}
        approval
        allowAllBotId={offersAllowAll(shown) ? shown.approvalBotId : undefined}
        onAnswer={onAnswer}
      />
      <AllowAllCardStatus botId={shown.approvalBotId} />
    </>,
  );
const button = (label: string) =>
  [...container.querySelectorAll("button")].find(
    (item) => item.textContent === label || item.getAttribute("aria-label") === label,
  );
async function press(label: string) {
  await act(async () => button(label)!.click());
  await settle();
}
const calls = (proc: string) => mocks.rpc.mock.calls.filter(([name]) => name === proc).length;

it("offers it only on a card the server marked, with what still asks", async () => {
  const onAnswer = vi.fn(async () => undefined);
  await card(block, onAnswer);
  expect(button(LABEL)?.getAttribute("aria-label")).toBe(`${LABEL}. ${NOTE}`);
  expect(container.textContent).toContain(NOTE);
  await card({ ...block, allowAll: undefined }, onAnswer);
  expect(button("Allow once")).toBeDefined();
  expect(button(LABEL)).toBeUndefined();
  await card({ ...block, receipt: { items: [], amountSource: "page" } }, onAnswer);
  expect(button(LABEL)).toBeUndefined();
});

it("turns it on first, then gives the card's own Allow, once", async () => {
  const started = deferred<unknown>();
  server.start = () => started.promise;
  const onAnswer = vi.fn(async () => undefined);
  await card(block, onAnswer);
  await act(async () => {
    button(LABEL)!.click();
    button(LABEL)!.click();
  });
  expect(button("Allow once")!.disabled).toBe(true);
  expect(onAnswer).not.toHaveBeenCalled();
  await act(async () => started.resolve(agent()));
  await settle();
  expect(mocks.rpc.mock.calls.filter(([proc]) => proc === "allowAll/start")).toEqual([
    ["allowAll/start", { botId: "bot-1" }],
  ]);
  expect(onAnswer.mock.calls).toEqual([["allow"]]);
});

it("answers nothing when it could not be turned on", async () => {
  server.start = async () => Promise.reject(new Error("offline"));
  const onAnswer = vi.fn(async () => undefined);
  await card(block, onAnswer);
  await press(LABEL);
  expect(onAnswer).not.toHaveBeenCalled();
  expect(mocks.alert).toHaveBeenCalledOnce();
  expect(mocks.alert.mock.calls[0]![1]).not.toContain("is on");
  expect(button("Allow once")!.disabled).toBe(false);
  expect(button(LABEL)).toBeDefined();
});

it("keeps the card and says it is on when only the answer failed", async () => {
  await card(block, async () => Promise.reject(new Error("offline")));
  await press(LABEL);
  expect(mocks.alert.mock.calls[0]![1]).toContain(
    "Allow all is on for 8 hours, but this answer did not go through.",
  );
  expect(button("Allow once")!.disabled).toBe(false);
  expect(button(LABEL)).toBeUndefined();
  expect(container.textContent).toContain("Allowing all, 8 h left");
  await press("Stop allowing all");
  expect(container.textContent).not.toContain("Allowing all");
});

it("runs for one agent: another's card still offers it, and stopping one leaves the other", async () => {
  server.list = async () => [agent(HOUR, "bot-2", "Bo"), agent(2 * HOUR, "bot-3", "Cy")];
  await card(block, async () => undefined);
  expect(button(LABEL)).toBeDefined();
  expect(container.textContent).not.toContain("Allowing all");
  await show(<SettingsRows />);
  expect(container.textContent).toContain("BoAllowing all, 1 h left");
  await press("Stop allowing all: Bo");
  expect(mocks.rpc.mock.calls.at(-1)).toEqual(["allowAll/stop", { botId: "bot-2" }]);
  expect(container.textContent).toBe("CyAllowing all, 2 h leftStop");
});

it("starts and stops in an agent's settings, and says when stopping failed", async () => {
  await show(<AllowAllSwitch botId="bot-1" />);
  expect(container.textContent).toContain(LABEL + NOTE);
  await press("false");
  expect(container.textContent).toContain("Allowing all, 8 h left");
  server.list = async () => [agent()];
  server.stop = async () => Promise.reject(new Error("offline"));
  await press("true");
  expect(mocks.alert).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("Allowing all, 8 h left");
  server.stop = async () => off;
  await press("true");
  expect(container.textContent).toContain(LABEL + NOTE);
});

it("counts down without asking the server again until it ends or the app comes back", async () => {
  server.list = async () => [agent(3 * 60_000)];
  await show(<AllowAllSwitch botId="bot-1" />);
  expect(container.textContent).toContain("Allowing all, 3 min left");
  const reads = calls("allowAll/list");
  await settle(61_000);
  expect(container.textContent).toContain("Allowing all, 2 min left");
  expect(calls("allowAll/list")).toBe(reads);
  // Stopped on another device while this one was away.
  const set = (state: string) =>
    act(async () => {
      mocks.appState.current = state;
      mocks.appState.change(state);
    });
  await set("background");
  server.list = async () => [agent(60_000)];
  await set("active");
  await settle();
  expect(container.textContent).toContain("Allowing all, 1 min left");
  server.list = async () => [];
  const before = calls("allowAll/list");
  await settle(60_000);
  expect(container.textContent).toContain(LABEL);
  expect(calls("allowAll/list")).toBe(before + 1);
});

it("sends a draft on its card only after turning it on", async () => {
  const draft: AskBlock = {
    ...block,
    outgoingDraft: {
      source: "Chat",
      values: { kind: "message", to: "Sam", body: "Hello" },
      keys: { to: "to", body: "body" },
    },
  };
  const answers = vi.fn(async () => ({ ok: true }));
  mocks.rpc.mockImplementation((proc: string) =>
    proc === "threads/answer"
      ? answers()
      : server[proc.replace("allowAll/", "") as keyof typeof server](),
  );
  server.start = async () => Promise.reject(new Error("offline"));
  await show(
    <OutgoingDraftCard
      block={draft}
      messageId="message-1"
      runId="run-1"
      target={{ botId: "bot-1" }}
      canAnswer
    />,
  );
  await press(LABEL);
  expect(answers).not.toHaveBeenCalled();
  expect(button(LABEL)!.disabled).toBe(false);
  server.start = async () => agent();
  await press(LABEL);
  expect(answers).toHaveBeenCalledOnce();
});

it("shows the time left on Today with Stop, and Review offers the button only when it is off", async () => {
  server.list = async () => [agent(90 * 60_000)];
  await show(
    <>
      <HomeAllowAllStrips />
      <HomeAllowAllButton botId="bot-1" busy={false} disabled={false} onPress={() => undefined} />
    </>,
  );
  expect(container.textContent).toContain("Allowing all, 1 h 30 min left");
  expect(button(LABEL)).toBeUndefined();
  await press("Stop");
  expect(calls("allowAll/stop")).toBe(1);
  expect(container.textContent).not.toContain("Allowing all");
  expect(button(LABEL)?.title).toBe(NOTE);
  expect(container.textContent).toContain(NOTE);
});

it("takes the time left off a card and Today at zero, even when the server cannot be asked", async () => {
  server.list = async () => [agent(60_000)];
  await show(
    <>
      <AllowAllCardStatus botId="bot-1" />
      <HomeAllowAllStrips />
    </>,
  );
  expect(container.textContent).toContain("Allowing all, 1 min left");
  server.list = async () => Promise.reject(new Error("offline"));
  await settle(60_000);
  expect(container.textContent).toBe("");
});
