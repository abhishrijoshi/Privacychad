// @vitest-environment jsdom

import { flush } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  me: vi.fn(async () => ({ phoneCallsEnabled: false })),
  voice: { status: vi.fn(async () => null) },
  bots: { list: vi.fn() },
  preferences: { update: vi.fn() },
  home: { runs: vi.fn(async () => ({ runs: [] })) },
  runs: { list: vi.fn() },
  tickets: { create: vi.fn(), list: vi.fn() },
  threads: { send: vi.fn() },
}));
vi.mock("../lib/query/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));

import { getLabs, setLabs } from "../lib/bootstrap";
import { AddTaskDialog } from "./AddTaskDialog";
import { writeAddTaskDraft } from "./add-draft";

const bot = (id: string, name: string, description = "") => ({
  id,
  name,
  description,
  color: "#5B9A8B",
  archivedAt: null,
});

let root: Root;
let onClose: ReturnType<typeof vi.fn<() => void>>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ addEventListener() {}, removeEventListener() {} }));
  for (const mock of [api.preferences.update, api.tickets.create, api.threads.send])
    mock.mockReset();
  api.bots.list
    .mockReset()
    .mockResolvedValue([bot("bot-1", "Ada"), bot("bot-2", "Bo", "Finds trains")]);
  setLabs(["board", "mail"]);
  api.tickets.list.mockReset().mockResolvedValue({ tickets: [] });
  writeAddTaskDraft(null, "");
  onClose = vi.fn<() => void>();
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function settle() {
  await act(async () => {
    await flush();
    await flush();
  });
}

async function open(text?: string) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <AddTaskDialog text={text} onClose={onClose} />
        </QueryClientProvider>
      </MemoryRouter>,
    ),
  );
  await settle();
}

const button = (name: string) =>
  [...document.querySelectorAll("button")].find((item) => item.textContent?.trim() === name)!;
const radio = (value: string) =>
  document.querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`)!;
const field = () => document.querySelector("textarea")!;
const click = (element: HTMLElement) => act(async () => element.click());
const enter = () =>
  act(async () => {
    field().dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });

it("picks no agent for the person, even when there is only one", async () => {
  api.bots.list.mockResolvedValue([bot("bot-1", "Ada")]);
  await open("Book a train");
  expect(radio("bot-1").checked).toBe(false);
  expect(radio("normal").checked).toBe(true);
  expect(button("Start").disabled).toBe(true);
  await enter();
  expect(api.tickets.create).not.toHaveBeenCalled();
});

it("starts one task with the picked agent and priority however often Start is pressed", async () => {
  api.tickets.create.mockResolvedValue({});
  await open("Book a train");
  await click(radio("bot-2"));
  await click(radio("urgent"));
  const start = button("Start");
  await act(async () => {
    start.click();
    start.click();
  });
  await settle();
  expect(api.tickets.create.mock.calls).toEqual([
    [{ title: "Book a train", priority: "urgent", assigneeBotId: "bot-2" }],
  ]);
  expect(api.preferences.update).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledOnce();
});

it("turns tasks on for the account first and keeps its other labs", async () => {
  setLabs(["mail"]);
  api.preferences.update.mockResolvedValue({ labs: ["mail", "board"] });
  api.tickets.create.mockResolvedValue({});
  await open("Book a train");
  await click(radio("bot-1"));
  await enter();
  await settle();
  expect(api.preferences.update).toHaveBeenCalledWith({
    labToggle: { feature: "board", enabled: true },
  });
  expect(getLabs()).toEqual(["mail", "board"]);
  expect(api.tickets.create).toHaveBeenCalledOnce();
});

it("puts the words in the agent's chat where the server refuses tasks", async () => {
  api.tickets.create.mockRejectedValue({ code: "NOT_FOUND", status: 404 });
  // The start first makes sure tasks are really on, then falls back.
  api.preferences.update.mockResolvedValue({ labs: ["mail", "board"] });
  api.threads.send.mockResolvedValue({});
  await open("Book a train");
  await click(radio("bot-2"));
  await click(button("Start"));
  await settle();
  expect(api.threads.send).toHaveBeenCalledWith(
    expect.objectContaining({ botId: "bot-2", text: "Book a train" }),
  );
  expect(onClose).toHaveBeenCalledOnce();
});

it("keeps the words and says so when the server cannot be reached", async () => {
  api.tickets.create.mockRejectedValue(new TypeError("Failed to fetch"));
  await open("Book a train");
  await click(radio("bot-1"));
  await click(button("Start"));
  await settle();
  expect(api.threads.send).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(field().value).toBe("Book a train");
  expect(document.querySelector('[role="alert"]')?.textContent).toBe("Could not reach the server");
  expect(button("Start").disabled).toBe(false);
});
