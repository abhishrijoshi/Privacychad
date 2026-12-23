// @vitest-environment jsdom

import type { MessageBlock } from "@rakazo/contracts";
import type { AskBlock, HomeTask } from "@rakazo/core";
import { deferred } from "@rakazo/core/test-async";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  haptic: vi.fn(),
  openChat: vi.fn(),
}));

vi.mock("../../../lib/api/api", () => ({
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
vi.mock("../../../lib/api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../../../lib/native/haptics", () => ({ hapticSuccess: mocks.haptic }));
vi.mock("../../../lib/home/home-nav", () => ({
  useHomeNav: () => ({ openChat: mocks.openChat }),
}));
vi.mock("../../../lib/home/use-home-look", () => ({
  useGlass: () => false,
  useHomePalette: () => ({ glass: {} }),
}));
vi.mock("../../../lib/native/native", () => ({
  useMobileTokens: () => ({}),
  useResolvedAppearance: () => "light",
}));
vi.mock("../../../lib/platform/open-url", () => ({ openExternalUrl: vi.fn() }));
vi.mock("../../../lib/messages/message-presentation", () => ({
  askOptions: (block: AskBlock) => block.actions ?? [],
}));
vi.mock("@rakazo/chat-ui/native", () => ({
  ChatMarkdown: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../bots/bot-avatar", () => ({ BotAvatar: () => null }));
vi.mock("../../native/native-symbol", () => ({ NativeSymbol: () => null }));
vi.mock("../../cards/AskTitle", () => ({ AskTitle: () => null }));
vi.mock("../../cards/routine-approval-detail", () => ({ RoutineApprovalDetail: () => null }));
vi.mock("../../cards/AskActions", async () => {
  const { createElement } = await import("react");
  return {
    AskActions: ({
      actions,
      onAnswer,
    }: {
      actions: { id: string; label: string }[];
      onAnswer: (answer: string) => Promise<void>;
    }) =>
      actions.map((action) =>
        createElement(
          "button",
          { key: action.id, onClick: () => void onAnswer(action.id) },
          action.label,
        ),
      ),
  };
});
vi.mock("react-native-keyboard-controller", () => ({
  useReanimatedKeyboardAnimation: () => ({ height: { value: 0 } }),
}));
vi.mock("react-native-reanimated", () => ({ default: {}, useAnimatedStyle: () => ({}) }));
vi.mock("react-native", async () => {
  const { createElement } = await import("react");
  return {
    AccessibilityInfo: { announceForAccessibility: vi.fn() },
    ActivityIndicator: () => null,
    Platform: { OS: "android" },
    ScrollView: () => null,
    StyleSheet: { create: <T,>(styles: T) => styles },
    TextInput: ({
      accessibilityLabel,
      value,
      onChangeText,
      editable,
    }: {
      accessibilityLabel: string;
      value: string;
      onChangeText: (text: string) => void;
      editable?: boolean;
    }) =>
      createElement("textarea", {
        "aria-label": accessibilityLabel,
        value,
        readOnly: editable === false,
        onChange: (event: { target: { value: string } }) => onChangeText(event.target.value),
      }),
    View: ({ children }: { children?: ReactNode }) => createElement("div", {}, children),
    useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
  };
});
vi.mock("../ui", async () => {
  const { createElement } = await import("react");
  return {
    HomeButton: ({
      label,
      onPress,
      disabled,
      busy,
    }: {
      label: string;
      onPress: () => void;
      disabled?: boolean;
      busy?: boolean;
    }) =>
      createElement("button", { onClick: onPress, disabled, "data-busy": String(!!busy) }, label),
    HomeIconButton: ({ label, onPress }: { label: string; onPress: () => void }) =>
      createElement("button", { onClick: onPress }, label),
    HomeSheet: ({ children, footer }: { children: ReactNode; footer: ReactNode }) =>
      createElement("div", {}, children, footer),
    HomeText: ({ children }: { children?: ReactNode }) => createElement("p", {}, children),
  };
});

import type { HomeData } from "../../../lib/home/use-home-data";
import { queryClient } from "../../../lib/query/query";
import { ReviewSheet } from "./ReviewSheet";

const task: HomeTask = {
  key: "ticket:t1",
  state: "needs_you",
  title: "December invoice",
  priority: "normal",
  botId: "bot-1",
  botName: "Ada",
  groupId: null,
  ticketId: "t1",
  runId: "run-1",
  waitingMessageId: "message-1",
  progress: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const draft: AskBlock = {
  kind: "ask",
  text: "Gmail",
  status: "pending",
  approvalEffectId: "effect-1",
  outgoingDraft: {
    source: "Gmail",
    values: { kind: "email", to: "sam@example.test", subject: "Hello", body: "Hi Sam" },
    keys: { to: "to", subject: "subject", body: "body" },
  },
  actions: [
    { id: "allow", label: "Send" },
    { id: "deny", label: "Discard" },
  ],
};
const payment: AskBlock = {
  ...draft,
  text: "Pay on shop.example.test?",
  outgoingDraft: undefined,
  receipt: { items: [], amount: "₹11,840", amountSource: "page" },
};

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let blocks: MessageBlock[];
let answer: (input: unknown) => Promise<unknown>;
let onClose: ReturnType<typeof vi.fn<() => void>>;
let refresh: ReturnType<typeof vi.fn<() => Promise<void>>>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.clearAllMocks();
  queryClient.clear();
  answer = async () => ({ ok: true });
  onClose = vi.fn<() => void>();
  refresh = vi.fn(async () => undefined);
  mocks.rpc.mockImplementation(async (proc: string, input: unknown) => {
    if (proc === "threads/messages")
      return { messages: [{ id: "message-1", runId: "run-1", blocks }] };
    if (proc === "threads/answer") return answer(input);
    if (proc === "tickets/get") return { id: "t1", title: "December invoice", status: "review" };
    if (proc === "tickets/comments")
      return [{ id: "c1", body: "Please check", authorName: "Ada", createdAt: "" }];
    return {};
  });
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(5)));
async function open(
  shown: HomeTask = task,
  tasks: Partial<HomeData["tasks"]> = { needsYou: [shown] },
) {
  const data = {
    tasks: { needsYou: [], working: [], waiting: [], done: [], ...tasks },
    bots: [],
    refresh,
  } as unknown as HomeData;
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <ReviewSheet task={shown} data={data} onClose={onClose} />
      </QueryClientProvider>,
    ),
  );
  await settle();
}
const button = (label: string) => {
  const found = [...container.querySelectorAll("button")].find((el) => el.textContent === label);
  if (!found) throw new Error(`No button ${label} in ${container.textContent}`);
  return found;
};
const press = (label: string) =>
  act(async () => {
    button(label).click();
    await vi.advanceTimersByTimeAsync(5);
  });
async function type(label: string, text: string) {
  const field = container.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!;
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  await act(async () => {
    set.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const calls = (proc: string) =>
  mocks.rpc.mock.calls.filter(([name]) => name === proc).map(([, input]) => input);

it("sends the message once, as edited, and only then says it was approved", async () => {
  blocks = [draft];
  const sending = deferred<unknown>();
  answer = () => sending.promise;
  await open();
  expect(container.textContent).toContain("sam@example.test");
  await press("Edit");
  await type("To", "kim@example.test");
  await press("Send it");
  await press("Send it");
  await press("Don’t send");
  expect(calls("threads/answer")).toEqual([
    {
      botId: "bot-1",
      runId: "run-1",
      messageId: "message-1",
      approvalEffectId: "effect-1",
      answer: JSON.stringify({
        outgoingDraft: { kind: "email", to: "kim@example.test", subject: "Hello", body: "Hi Sam" },
      }),
    },
  ]);
  expect(container.textContent).not.toContain("Approved");
  blocks = [{ ...draft, status: "answered", answer: "allow" }];
  await act(async () => sending.resolve({ ok: true }));
  await settle();
  expect(container.textContent).toContain("Approved. Ada will send it.");
  expect(mocks.haptic).toHaveBeenCalledOnce();
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => void (await vi.advanceTimersByTimeAsync(2_500)));
  expect(refresh).toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it("stays open between questions, and closes once the agent is done", async () => {
  const question = (text: string): MessageBlock => ({ kind: "ask", text, status: "pending" });
  blocks = [question("What size?")];
  await open();
  await type("Type your answer", "Medium");
  await press("Send answer");
  await act(async () => void (await vi.advanceTimersByTimeAsync(2_500)));
  // The answered question is still in the list, then its agent works on.
  expect(container.textContent).toContain("Ada is working on it");
  const working = { ...task, state: "working" as const, waitingMessageId: null };
  await open(task, { working: [working] });
  await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
  expect(container.textContent).toContain("Ada is working on it");
  expect(onClose).not.toHaveBeenCalled();

  blocks = [question("Which colour?")];
  mocks.rpc.mockImplementation(async (proc: string) =>
    proc === "threads/messages"
      ? { messages: [{ id: "message-2", runId: "run-1", blocks }] }
      : { ok: true },
  );
  await open(task, { needsYou: [{ ...task, waitingMessageId: "message-2" }] });
  expect(container.textContent).not.toContain("is working on it");
  expect(container.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("");
  await type("Type your answer", "Blue");
  await press("Send answer");
  expect(calls("threads/answer").at(-1)).toMatchObject({ messageId: "message-2", answer: "Blue" });
  await act(async () => void (await vi.advanceTimersByTimeAsync(2_500)));
  await open(task, {});
  expect(container.textContent).toContain("Nothing else needs you");
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => void (await vi.advanceTimersByTimeAsync(4_500)));
  expect(onClose).toHaveBeenCalledOnce();
});

it("does not send without a recipient or to a broken address", async () => {
  blocks = [draft];
  await open();
  await press("Edit");
  await type("To", "");
  expect(button("Send it").disabled).toBe(true);
  expect(container.textContent).toContain("Add who it goes to.");
  await type("To", "sam@");
  expect(button("Send it").disabled).toBe(true);
  expect(container.textContent).toContain("Check the address it goes to.");
  await press("Send it");
  expect(calls("threads/answer")).toEqual([]);
});

it("keeps the edits and allows another press when sending fails", async () => {
  blocks = [draft];
  answer = () => Promise.reject(new Error("offline"));
  await open();
  await press("Edit");
  await type("Message", "Hi Sam, one more thing");
  await press("Send it");
  expect(
    container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')!.value,
  ).toBe("Hi Sam, one more thing");
  expect(container.textContent).not.toContain("Approved");
  expect(onClose).not.toHaveBeenCalled();
  answer = async () => ({ ok: true });
  await press("Send it");
  expect(calls("threads/answer")).toHaveLength(2);
});

it("says how the card ended when someone else answered it first", async () => {
  blocks = [draft];
  answer = () => {
    blocks = [{ ...draft, status: "answered", answer: "deny" }];
    return Promise.reject(Object.assign(new Error("No longer waiting"), { code: "CONFLICT" }));
  };
  await open();
  await press("Send it");
  expect(container.textContent).toContain("This was already turned down.");
  expect(container.textContent).not.toContain("Approved");
  expect([...container.querySelectorAll("button")].map((el) => el.textContent)).not.toContain(
    "Send it",
  );
});

it("names the amount on the button that pays, and leaves it off when the page shows none", async () => {
  blocks = [payment];
  await open();
  expect(container.textContent).toContain("shop.example.test");
  await press("Pay ₹11,840");
  expect(calls("threads/answer")).toMatchObject([{ answer: "allow" }]);

  await act(async () => root.render(null));
  queryClient.clear();
  blocks = [
    {
      ...payment,
      text: "Complete a payment on this page?",
      receipt: { items: [], amountSource: "page" },
    },
  ];
  await open();
  expect(container.textContent).toContain("The page doesn't show a total");
  expect(container.textContent).toContain("Not known. Open the chat to check it.");
  expect(button("Pay").disabled).toBe(false);
});

it("never offers a place to type a password", async () => {
  blocks = [{ kind: "ask", text: "Your password", input: "secret", status: "pending" }];
  await open();
  expect(container.querySelector("textarea")).toBeNull();
  await press("Open chat");
  expect(mocks.openChat).toHaveBeenCalledWith(task);
  expect(calls("threads/answer")).toEqual([]);
});

it("answers a question that has no choices with what was typed", async () => {
  blocks = [{ kind: "ask", text: "Which day?", status: "pending" }];
  await open();
  expect(button("Send answer").disabled).toBe(true);
  await type("Type your answer", " Monday ");
  await press("Send answer");
  expect(calls("threads/answer")).toMatchObject([{ answer: "Monday" }]);
  expect(container.textContent).toContain("Answer sent.");
});

it("writes the note before it sends a task back, and only once when the move fails", async () => {
  let moves = 0;
  const base = mocks.rpc.getMockImplementation()!;
  mocks.rpc.mockImplementation(async (proc: string, input: unknown) => {
    if (proc === "tickets/move" && ++moves === 1) throw new Error("offline");
    return base(proc, input);
  });
  await open({ ...task, waitingMessageId: null });
  expect(container.textContent).toContain("Please check");
  await press("Send it back");
  expect(button("Send it back").disabled).toBe(true);
  await type("What should change?", "Use the new address");
  await press("Send it back");
  await press("Send it back");
  expect(calls("tickets/comment")).toEqual([{ ticketId: "t1", body: "Use the new address" }]);
  expect(calls("tickets/move")).toEqual([
    { id: "t1", status: "todo" },
    { id: "t1", status: "todo" },
  ]);
  expect(container.textContent).toContain("Your note is saved.");
});
