// @vitest-environment jsdom

import type { MessageBlock } from "@rakazo/contracts";
import type { HomeTask } from "@rakazo/core";
import { deferred, flush } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  bots: { list: vi.fn(async () => []) },
  allowAll: { list: vi.fn(), start: vi.fn() },
  home: { runs: vi.fn(async () => ({ runs: [] })) },
  runs: { list: vi.fn() },
  threads: { messages: vi.fn(), answer: vi.fn(), send: vi.fn() },
  tickets: { get: vi.fn(), comments: vi.fn(), comment: vi.fn(), update: vi.fn() },
  computer: { release: vi.fn(), preview: vi.fn(async () => null) },
}));
vi.mock("../lib/query/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));
vi.mock("@rakazo/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  useLinkFavicon: () => ({ icon: null, unusable: () => undefined }),
}));

import { ReviewPanel } from "./ReviewPanel";

type Ask = Extract<MessageBlock, { kind: "ask" }>;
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
  waitingMessageId: "m1",
  progress: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const email: Ask = {
  kind: "ask",
  text: "Mail",
  status: "pending",
  approvalEffectId: "effect-1",
  actions: [
    { id: "allow", label: "Send" },
    { id: "deny", label: "Discard" },
  ],
  outgoingDraft: {
    source: "Mail",
    values: {
      kind: "email",
      to: "accounts@studio.example",
      subject: "Invoice",
      body: "Hello",
    },
    keys: { to: "to", subject: "subject", body: "body" },
  },
};
const payment: Ask = {
  kind: "ask",
  text: "Pay on shop.example?",
  status: "pending",
  approvalEffectId: "effect-1",
  actions: [
    { id: "allow", label: "Allow once" },
    { id: "deny", label: "Deny" },
  ],
  receipt: {
    items: [{ name: "Two seats", amount: "₹11,500" }],
    amount: "₹11,840",
    amountSource: "page",
    button: "Place order",
  },
};

let root: Root;
let onDone: ReturnType<typeof vi.fn<() => void>>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ addEventListener() {}, removeEventListener() {} }));
  for (const group of [api.threads, api.tickets])
    for (const mock of Object.values(group)) mock.mockReset();
  api.allowAll.list.mockResolvedValue([]);
  onDone = vi.fn<() => void>();
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function settle() {
  await act(async () => {
    await flush();
    await flush();
  });
}

async function show(blocks: MessageBlock[], shown: HomeTask = task) {
  api.threads.messages.mockResolvedValue({
    threadId: "thread-1",
    olderCursor: null,
    messages: [{ id: "m1", threadId: "thread-1", role: "bot", runId: "run-1", blocks }],
  });
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <ReviewPanel task={shown} onDone={onDone} />
        </QueryClientProvider>
      </MemoryRouter>,
    ),
  );
  await settle();
  // The person has had time to read it.
  const now = performance.now() + 1_000;
  vi.spyOn(performance, "now").mockReturnValue(now);
}

const button = (name: string) =>
  [...document.querySelectorAll("button")].find((item) => item.textContent?.trim() === name)!;
const fieldOf = (label: string) =>
  [...document.querySelectorAll("label")].find((item) => item.textContent === label)!
    .control as HTMLTextAreaElement;
async function type(field: HTMLTextAreaElement, value: string) {
  await act(async () => {
    const proto = Object.getPrototypeOf(field) as object;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("shows the full address and sends one edited answer however often it is pressed", async () => {
  const accepted = deferred<{ ok: true }>();
  api.threads.answer.mockReturnValue(accepted.promise);
  await show([email]);
  expect(fieldOf("To").value).toBe("accounts@studio.example");
  await type(fieldOf("Subject"), "Invoice for December");
  const send = button("Send it");
  await act(async () => {
    send.click();
    send.click();
  });
  expect(button("Sending…").disabled).toBe(true);
  expect(onDone).not.toHaveBeenCalled();
  await act(async () => accepted.resolve({ ok: true }));
  await settle();
  expect(api.threads.answer).toHaveBeenCalledOnce();
  const sent = api.threads.answer.mock.calls[0]![0];
  expect(sent).toMatchObject({
    botId: "bot-1",
    runId: "run-1",
    messageId: "m1",
    approvalEffectId: "effect-1",
  });
  expect(JSON.parse(sent.answer).outgoingDraft).toMatchObject({
    to: "accounts@studio.example",
    subject: "Invoice for December",
  });
  expect(onDone).toHaveBeenCalledOnce();
});

it.each([
  ["an edited message", { ...email, approvalBotId: "bot-1", allowAll: true as const }],
  [
    "any other approval",
    {
      ...payment,
      text: "Allow Update a page?",
      receipt: undefined,
      approvalBotId: "bot-1",
      allowAll: true as const,
    },
  ],
])("turns on Allow all before it approves %s, for that card alone", async (_, block) => {
  const steps: string[] = [];
  api.allowAll.start.mockImplementation(async () => {
    steps.push("start");
    return { botId: "bot-1", name: "Ada", remainingMs: 28_800_000 };
  });
  api.threads.answer.mockImplementation(async () => void steps.push("answer"));
  await show([block]);
  await act(async () => button("Allow all for 8 hours").click());
  await settle();
  expect(steps).toEqual(["start", "answer"]);
  expect(api.allowAll.start.mock.calls).toEqual([[{ botId: "bot-1" }]]);
  const sent = api.threads.answer.mock.calls[0]![0];
  expect(sent).toMatchObject({ messageId: "m1", approvalEffectId: "effect-1" });
  if (block.outgoingDraft)
    expect(JSON.parse(sent.answer).outgoingDraft.to).toBe("accounts@studio.example");
  else expect(sent.answer).toBe("allow");
  expect(onDone).toHaveBeenCalledOnce();
});

it("offers no Allow all on a payment, and none that lands too soon counts", async () => {
  await show([{ ...payment, approvalBotId: "bot-1", allowAll: true }]);
  expect(button("Allow all for 8 hours")).toBeUndefined();
  await act(async () => root.unmount());
  document.body.replaceChildren();
  await show([{ ...email, approvalBotId: "bot-1", allowAll: true }]);
  vi.mocked(performance.now).mockRestore();
  await act(async () => button("Allow all for 8 hours").click());
  await settle();
  expect(api.allowAll.start).not.toHaveBeenCalled();
});

it("cannot send without a recipient", async () => {
  await show([email]);
  await type(fieldOf("To"), "");
  expect(button("Send it").disabled).toBe(true);
  expect(document.body.textContent).toContain("Add who it goes to before you send it.");
});

it("keeps the edits when the card no longer waits, and says nothing changed", async () => {
  api.threads.answer.mockRejectedValue({ code: "CONFLICT", status: 409, message: "gone" });
  await show([email]);
  await type(fieldOf("Subject"), "Edited");
  await act(async () => button("Send it").click());
  await settle();
  expect(fieldOf("Subject").value).toBe("Edited");
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("already answered");
  expect(onDone).not.toHaveBeenCalled();
});

it("shows a payment's site and total and pays only that card", async () => {
  api.threads.answer.mockResolvedValue({ ok: true });
  await show([payment]);
  expect(document.querySelector("h2")?.textContent).toBe("Pay on shop.example?");
  expect(document.body.textContent).toContain("Two seats");
  await act(async () => button("Pay ₹11,840").click());
  await settle();
  expect(api.threads.answer).toHaveBeenCalledWith({
    botId: "bot-1",
    runId: "run-1",
    messageId: "m1",
    answer: "allow",
    approvalEffectId: "effect-1",
  });
});

it("sends every option ticked, with the person's own words beside them", async () => {
  api.threads.answer.mockResolvedValue({ ok: true });
  await show([
    {
      kind: "ask",
      text: "Which days work?",
      status: "pending",
      multiple: true,
      actions: [
        { id: "mon", label: "Monday" },
        { id: "tue", label: "Tuesday" },
        { id: "wed", label: "Wednesday" },
      ],
    },
  ]);
  const box = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="checkbox"]')].find(
      (item) => item.getAttribute("aria-label") === name,
    )!;
  expect(button("Send").disabled).toBe(true);
  for (const name of ["Monday", "Wednesday", "Something else"])
    await act(async () => box(name).click());
  await type(
    document.querySelector<HTMLTextAreaElement>('[aria-label="Your answer"]')!,
    "Friday too",
  );
  await act(async () => button("Send").click());
  await settle();
  expect(api.threads.answer).toHaveBeenCalledExactlyOnceWith({
    botId: "bot-1",
    runId: "run-1",
    messageId: "m1",
    answer: { selectedIds: ["mon", "wed"], otherAnswer: "Friday too" },
  });
  expect(onDone).toHaveBeenCalledOnce();
});

it("ignores a press that lands as the card appears, meant for the one before it", async () => {
  await show([payment]);
  vi.mocked(performance.now).mockRestore();
  await act(async () => button("Pay ₹11,840").click());
  await settle();
  expect(api.threads.answer).not.toHaveBeenCalled();
});

it("says so when a payment names no total and no site", async () => {
  await show([
    {
      ...payment,
      text: "Complete a payment on this page?",
      receipt: { items: [], amountSource: "page" },
    },
  ]);
  expect(document.body.textContent).toContain("The page did not show a total.");
  expect(document.body.textContent).toContain("We could not tell which site this is.");
  expect(button("Pay")).toBeDefined();
});

it("never takes a password or code here", async () => {
  await show([
    { kind: "ask", text: "Your code", input: "secret", purpose: "otp", status: "pending" },
  ]);
  expect(document.querySelector("input, textarea")).toBeNull();
  const links = [...document.querySelectorAll("a")].map((link) => link.getAttribute("href"));
  expect(links.at(-1)).toBe("/app/bot-1?m=m1");
});

it("says how a card ended when it stopped waiting", async () => {
  await show([{ ...email, expired: true }]);
  expect(document.querySelector("h2")?.textContent).toBe("This request expired");
  expect(button("Send it")).toBeUndefined();
});

it("sends a task back with one note, going on where a failed try stopped", async () => {
  api.tickets.get.mockResolvedValue({ id: "t1", ref: "T-1", title: "Draft", description: null });
  api.tickets.comments.mockResolvedValue([]);
  api.tickets.comment.mockResolvedValue({});
  api.tickets.update.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue({});
  await show([], { ...task, waitingMessageId: null, runId: null });
  await act(async () => button("Send it back").click());
  expect(button("Send it back").disabled).toBe(true);
  await type(fieldOf("What should change?"), "Shorter please");
  for (let press = 0; press < 2; press += 1) {
    await act(async () => button("Send it back").click());
    await settle();
  }
  expect(api.tickets.comment.mock.calls).toEqual([[{ ticketId: "t1", body: "Shorter please" }]]);
  const moved = [{ id: "t1", status: "todo" }];
  expect(api.tickets.update.mock.calls).toEqual([moved, moved]);
  expect(api.threads.send).not.toHaveBeenCalled();
  expect(onDone).toHaveBeenCalledOnce();
});
