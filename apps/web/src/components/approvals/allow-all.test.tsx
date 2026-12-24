// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { deferred, flush } from "@rakazo/core/test-async";
import {
  focusManager,
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  allowAll: { get: vi.fn(), start: vi.fn(), stop: vi.fn() },
}));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("../../lib/query/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));
const call = vi.hoisted(() => ({ session: null as unknown, answer: vi.fn() }));
vi.mock("../../lib/calls/call-session", () => ({
  answerCallApproval: call.answer,
  endCall: vi.fn(),
  setCallMinimized: vi.fn(),
  toggleMute: vi.fn(),
  toggleTranscript: vi.fn(),
  useCallSession: () => call.session,
}));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn(), useParams: () => ({}) }));
vi.mock("@rakazo/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
vi.mock("@rakazo/ui-web", async (original) => ({
  ...(await original<typeof import("@rakazo/ui-web")>()),
  toast: { error: toastError, success: vi.fn() },
}));

import { spaceChanged } from "../../lib/query/space-changes";
import { CallCard } from "../call/CallCard";
import type { AskBlock } from "../messages/AskCard";
import { AskCard } from "../messages/AskCard";
import { OutgoingDraftCard } from "../messages/OutgoingDraftCard";
import { AllowAllSettingsRow, AllowAllStrip } from "./allow-all";

const HOUR = 3_600_000;
const off = { active: false, until: null, remainingMs: 0 };
const on = (remainingMs = 8 * HOUR) => ({
  active: true,
  until: "2026-01-01T08:00:00.000Z",
  remainingMs,
});
const card: AskBlock = {
  kind: "ask",
  text: "Allow Update a page?",
  status: "pending",
  approvalEffectId: "effect-1",
  allowAll: true,
  actions: [
    { id: "allow", label: "Allow once" },
    { id: "deny", label: "Deny" },
  ],
};
const LABEL = "Allow all for 8 hours";

let root: Root;
let container: HTMLDivElement;
let client: QueryClient;
beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const mock of [...Object.values(api.allowAll), toastError]) mock.mockReset();
  api.allowAll.get.mockResolvedValue(off);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => void (await flush()));
async function render(node: ReactNode) {
  await act(async () =>
    root.render(<QueryClientProvider client={client}>{node}</QueryClientProvider>),
  );
  await settle();
}
const ask = (block: AskBlock, onAnswer: (answer: unknown) => Promise<void>, canAnswer = true) =>
  render(
    <AskCard
      block={block}
      canAnswer={canAnswer}
      canDismiss={false}
      onAnswer={onAnswer}
      onDismiss={async () => undefined}
    />,
  );
const button = (name: string) =>
  [...container.querySelectorAll("button")].find(
    (item) => item.textContent === name || item.getAttribute("aria-label") === name,
  );
async function press(name: string) {
  await act(async () => button(name)!.click());
  await settle();
}

it("shows the button only on a waiting card the server marked", async () => {
  const onAnswer = vi.fn(async () => undefined);
  await ask(card, onAnswer);
  expect(button(LABEL)).toBeDefined();
  const note = document.getElementById(button(LABEL)!.getAttribute("aria-describedby")!);
  expect(note?.textContent).toBe("Payments, deletes and server commands still ask.");
  await ask({ ...card, allowAll: undefined }, onAnswer);
  expect(button("Allow once")).toBeDefined();
  expect(button(LABEL)).toBeUndefined();
  await ask(card, onAnswer, false);
  expect(button(LABEL)).toBeUndefined();
});

it("turns it on first, then gives the card's own Allow, once", async () => {
  const started = deferred<ReturnType<typeof on>>();
  api.allowAll.start.mockReturnValue(started.promise);
  const onAnswer = vi.fn(async () => undefined);
  await ask(card, onAnswer);
  await act(async () => {
    button(LABEL)!.click();
    button(LABEL)!.click();
  });
  expect(button("Allow once")!.disabled).toBe(true);
  expect(onAnswer).not.toHaveBeenCalled();
  await act(async () => started.resolve(on()));
  await settle();
  expect(api.allowAll.start).toHaveBeenCalledOnce();
  expect(onAnswer.mock.calls).toEqual([["allow"]]);
  expect(button("Allow once")).toBeUndefined();
});

it("leaves the card waiting when it could not be turned on", async () => {
  api.allowAll.start.mockRejectedValue(new Error("fetch failed"));
  const onAnswer = vi.fn(async () => undefined);
  await ask(card, onAnswer);
  await press(LABEL);
  expect(onAnswer).not.toHaveBeenCalled();
  expect(container.querySelector('[role="alert"]')?.textContent).toBeTruthy();
  expect(container.textContent).not.toContain("Allow all is on");
  expect(button("Allow once")!.disabled).toBe(false);
  expect(button(LABEL)).toBeDefined();
});

it("says it is on when only the answer failed, and leaves the card to be answered", async () => {
  api.allowAll.start.mockResolvedValue(on());
  const onAnswer = vi.fn(async () => {
    throw new Error("nope");
  });
  await ask(card, onAnswer);
  await press(LABEL);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "Allow all is on for 8 hours, but this answer did not go through.",
  );
  expect(container.textContent).toContain("Allowing all, 8 h left");
  expect(button("Allow once")!.disabled).toBe(false);
  // It runs now, so there is nothing more to turn on.
  expect(button(LABEL)).toBeUndefined();
});

it("sends a draft as edited after turning it on", async () => {
  api.allowAll.start.mockResolvedValue(on());
  const onAnswer = vi.fn(async (_answer: string) => undefined);
  const outgoingDraft: NonNullable<AskBlock["outgoingDraft"]> = {
    source: "Chat",
    values: { kind: "message", to: "Sam", body: "Hello" },
    keys: { to: "to", body: "body" },
  };
  await render(
    <OutgoingDraftCard block={{ ...card, outgoingDraft }} canAnswer onAnswer={onAnswer} />,
  );
  await press(LABEL);
  expect(onAnswer).toHaveBeenCalledOnce();
  expect(JSON.parse(onAnswer.mock.calls[0]![0])).toEqual({ outgoingDraft: outgoingDraft.values });
  expect(container.textContent).toContain("Approved");
});

it("shows the time left on a card that still asks, and stops at once", async () => {
  api.allowAll.get.mockResolvedValue(on(6.2 * HOUR));
  api.allowAll.stop.mockResolvedValue(off);
  await ask({ ...card, allowAll: undefined }, async () => undefined);
  expect(container.textContent).toContain("Allowing all, 6 h 12 min left");
  await press("Stop allowing all");
  expect(container.textContent).not.toContain("Allowing all");
});

it("starts and stops in settings, and says when stopping failed", async () => {
  api.allowAll.start.mockResolvedValue(on());
  api.allowAll.stop.mockRejectedValueOnce(new Error("fetch failed")).mockResolvedValue(off);
  await render(<AllowAllSettingsRow />);
  expect(container.textContent).toContain(LABEL);
  api.allowAll.get.mockResolvedValue(on());
  await press("Start allowing all for 8 hours");
  expect(container.textContent).toContain("Allowing all, 8 h left");
  await press("Stop allowing all");
  expect(toastError).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("Allowing all");
  await press("Stop allowing all");
  expect(container.textContent).toContain(LABEL);
});

it("reads again when the server says the person's preferences changed", async () => {
  await render(<AllowAllSettingsRow />);
  // Stopped or started on another device.
  api.allowAll.get.mockResolvedValue(on(HOUR));
  await act(async () => spaceChanged("preferences", client));
  await settle();
  expect(container.textContent).toContain("Allowing all, 1 h left");
});

it("reads again on focus and on reconnect", async () => {
  await render(<AllowAllStrip home />);
  expect(container.textContent).toBe("");
  api.allowAll.get.mockResolvedValue(on(2 * HOUR));
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await settle();
  expect(container.textContent).toContain("Allowing all, 2 h left");
  api.allowAll.get.mockResolvedValue(off);
  await act(async () => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
  });
  await settle();
  expect(container.textContent).toBe("");
  focusManager.setFocused(undefined);
});

it("goes away at zero, even when the server cannot be asked", async () => {
  api.allowAll.get.mockResolvedValueOnce(on(60)).mockRejectedValue(new Error("offline"));
  await render(<AllowAllStrip home />);
  expect(container.textContent).toContain("Allowing all, 1 min left");
  await act(async () => new Promise((resolve) => setTimeout(resolve, 120)));
  expect(container.textContent).toBe("");
  expect(api.allowAll.get).toHaveBeenCalledTimes(2);
});

it("offers it on an approval during a call, and answers that approval", async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  api.allowAll.start.mockResolvedValue(on());
  call.answer.mockResolvedValue(undefined);
  const approval = { runId: "run-1", messageId: "message-1", block: card };
  call.session = {
    botId: "bot-1",
    botName: "Ada",
    phase: "listening",
    exchanges: [],
    approval,
  };
  await render(<CallCard onSettings={() => undefined} />);
  const pressed = [...document.querySelectorAll("button")].find(
    (item) => item.textContent === LABEL,
  );
  await act(async () => pressed!.click());
  await settle();
  expect(api.allowAll.start).toHaveBeenCalledOnce();
  expect(call.answer.mock.calls).toEqual([[approval, "allow"]]);
});
