// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { flush } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const answer = vi.fn(async () => ({ ok: true }));
  const nothing = vi.fn(async () => []);
  const task = {
    key: "run:1",
    state: "needs_you",
    title: "Plan the week",
    priority: "normal",
    botId: "bot-1",
    botName: "Ada",
    groupId: null,
    ticketId: null,
    runId: "run-1",
    waitingMessageId: "m1",
    progress: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const question = {
    kind: "ask",
    text: "Which days work?",
    status: "pending",
    multiple: true,
    actions: [
      { id: "mon", label: "Monday" },
      { id: "tue", label: "Tuesday" },
      { id: "wed", label: "Wednesday" },
    ],
  };
  const api = {
    bots: { list: nothing },
    allowAll: { get: async () => ({ active: false, until: null, remainingMs: 0 }), start: vi.fn() },
    home: { runs: async () => ({ runs: [] }) },
    models: { credentials: nothing, list: nothing },
    runs: { list: async () => ({ runs: [] }) },
    threads: {
      answer,
      messages: async () => ({
        threadId: "thread-1",
        olderCursor: null,
        messages: [
          { id: "m1", threadId: "thread-1", role: "bot", runId: "run-1", blocks: [question] },
        ],
      }),
    },
    computer: { release: vi.fn(), preview: async () => null },
  };
  return { answer, task, api };
});
vi.mock("../lib/query/rpc", () => ({
  rpc: mocks.api,
  rpcForSpace: () => mocks.api,
  createSpaceRpc: () => mocks.api,
  selectedSpaceId: () => null,
}));
vi.mock("@rakazo/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  useLinkFavicon: () => ({ icon: null, unusable: () => undefined }),
}));
vi.mock("./use-home-data", () => ({
  useHomeData: () => ({
    tasks: { needsYou: [mocks.task], working: [], waiting: [], done: [] },
    bots: [],
    loading: false,
    error: null,
    refresh: async () => {},
  }),
}));
vi.mock("./today-search", () => ({ TodaySearch: () => null }));
vi.mock("./today-news", () => ({ TodayNews: () => null }));
vi.mock("../lib/auth/auth", () => ({
  authClient: { useSession: () => ({ data: { user: { name: "Test Person" } } }) },
}));

import { HomeNavContext } from "./home-nav";
import { TodayPage } from "./TodayPage";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  i18n.loadAndActivate({ locale: "en", messages: {} });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: true }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("answers a question with several ticked options on Today itself", async () => {
  const nav = {
    openAddTask: vi.fn(),
    openReview: vi.fn(),
    closeReview: vi.fn(),
    openSettings: vi.fn(),
    reviewing: null,
  };
  const settle = () =>
    act(async () => {
      await flush();
      await flush();
    });
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/app/today"]}>
          <HomeNavContext value={nav}>
            <TodayPage />
          </HomeNavContext>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await settle();
  // The person has had time to read it.
  vi.spyOn(performance, "now").mockReturnValue(performance.now() + 1_000);
  const box = (name: string) =>
    host.querySelector<HTMLElement>(`[role="checkbox"][aria-label="${name}"]`)!;
  for (const name of ["Monday", "Wednesday"]) await act(async () => box(name).click());
  const send = [...host.querySelectorAll("button")].find((item) => item.textContent === "Send")!;
  await act(async () => send.click());
  await settle();
  expect(mocks.answer).toHaveBeenCalledExactlyOnceWith({
    botId: "bot-1",
    runId: "run-1",
    messageId: "m1",
    answer: { selectedIds: ["mon", "wed"] },
  });
});
