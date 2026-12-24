// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import type { AllowAllStatus, Bot } from "@rakazo/contracts";
import type { HomeTask, HomeTasks } from "@rakazo/core";
import { flush } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  messages: vi.fn(async (_input: unknown): Promise<{ messages: unknown[] }> => ({ messages: [] })),
  news: vi.fn(),
  newsOn: true,
  allowAll: vi.fn<() => Promise<AllowAllStatus>>(async () => ({
    active: false,
    until: null,
    remainingMs: 0,
  })),
  refresh: vi.fn(async () => {}),
  data: {} as Record<string, unknown>,
  credentials: [] as Record<string, unknown>[],
  organizations: [] as { id: string; name: string; hasUnread: boolean }[],
  switchOrganization: vi.fn(),
}));
vi.mock("./use-home-data", () => ({ useHomeData: () => mocks.data }));
vi.mock("./today-search", () => ({ TodaySearch: () => null }));
vi.mock("./ReviewPanel", () => ({
  ReviewPanel: ({ task, onDone }: { task: HomeTask; onDone: () => void }) => (
    <button type="button" data-testid="review" onClick={onDone}>
      {task.title}
    </button>
  ),
}));
vi.mock("../lib/query/query", () => ({
  useSave: () => ({ run: () => undefined, pending: false }),
  useQueryUserId: () => "user-1",
  useSpaceQueries: () => ({
    models: {
      credentials: {
        queryOptions: () => ({
          queryKey: ["credentials", mocks.credentials],
          queryFn: async () => mocks.credentials,
        }),
      },
      list: {
        queryOptions: () => ({
          queryKey: ["models"],
          queryFn: async () => [{ provider: "anthropic", providerName: "Claude" }],
        }),
      },
    },
    threads: {
      messages: {
        queryOptions: ({ input }: { input: unknown }) => ({
          queryKey: ["messages", typeof input === "symbol" ? null : input],
          queryFn: () => mocks.messages(input),
          enabled: typeof input !== "symbol",
        }),
      },
    },
    allowAll: { get: { queryKey: () => ["allowAll"], call: mocks.allowAll } },
    home: {
      news: {
        queryOptions: ({ input }: { input: { place: string } }) => ({
          queryKey: ["news", input.place],
          queryFn: () => mocks.news(input),
        }),
      },
    },
  }),
}));
vi.mock("../lib/auth/auth", () => ({
  authClient: { useSession: () => ({ data: { user: { name: "Test Person" } } }) },
}));
vi.mock("../lib/use-lab", () => ({
  useWorkspaceApps: () => [],
  useLab: () => mocks.newsOn,
}));
vi.mock("../lib/spaces/organizations", () => ({
  useOrganizations: () => ({ organizations: mocks.organizations, activeOrganizationId: "org-1" }),
  switchOrganization: mocks.switchOrganization,
}));

import { WORKSPACE_APPS } from "@rakazo/contracts";
import type { HomeNav } from "./home-nav";
import { HomeNavContext } from "./home-nav";
import { HomeMenu } from "./menu";
import { TodayPage } from "./TodayPage";
import { homeNewsPlace } from "./today-news-place";
import { ReviewDialog } from "./today-review";
import { closedSignInNotice } from "./today-sign-in";

const NONE: HomeTasks = { needsYou: [], working: [], waiting: [], done: [] };
const task = (over: Partial<HomeTask> & Pick<HomeTask, "key" | "title">): HomeTask => ({
  state: "working",
  priority: "normal",
  botId: "bot-1",
  botName: "Test Agent",
  groupId: null,
  ticketId: null,
  runId: null,
  waitingMessageId: null,
  progress: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});
const first = task({ key: "run:1", title: "First ask", waitingMessageId: "message-1" });
const second = task({ key: "run:2", title: "Second ask", waitingMessageId: "message-2" });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let nav: HomeNav;
let wide: boolean;
beforeEach(() => {
  i18n.loadAndActivate({ locale: "en", messages: {} });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: wide }));
  wide = true;
  homeNewsPlace.set("");
  mocks.news.mockReset();
  mocks.newsOn = true;
  mocks.refresh.mockClear();
  mocks.organizations = [];
  mocks.credentials = [];
  closedSignInNotice.set("");
  show(NONE);
  nav = {
    openAddTask: vi.fn(),
    openReview: vi.fn(),
    closeReview: vi.fn(),
    openSettings: vi.fn(),
    reviewing: null,
  };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function show(tasks: Partial<HomeTasks>, over: Record<string, unknown> = {}) {
  mocks.data = {
    tasks: { ...NONE, ...tasks },
    bots: [] as Bot[],
    loading: false,
    error: null,
    refresh: mocks.refresh,
    ...over,
  };
}
const queryClient = new QueryClient();
async function render(children = <TodayPage />, path = "/app/today") {
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <HomeNavContext value={nav}>{children}</HomeNavContext>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await flush();
  });
}
const heading = () => host.querySelector("h1")?.textContent;
const button = (name: string) =>
  [...host.querySelectorAll("button")].find(
    (item) => (item.getAttribute("aria-label") ?? item.textContent) === name,
  );
const press = (name: string) => act(async () => button(name)?.click());
const review = () => host.querySelector('[data-testid="review"]')?.textContent;

it("counts what needs the person and shows the first one's review beside the list", async () => {
  show({ needsYou: [first, second] });
  await render();
  expect(heading()).toBe("2 things need you");
  expect(review()).toBe("First ask");
  expect(host.querySelector("aside")?.textContent).toContain("1 of 2");
  await press("Review: Second ask");
  expect(nav.openReview).toHaveBeenCalledWith(second);
});

it("says when a model sign-in ends soon or has ended, until it is closed", async () => {
  const connection = { id: "c1", provider: "anthropic", label: "Claude", hasKey: true };
  const notice = () => host.querySelector('[role="status"]')?.textContent;
  const day = 24 * 60 * 60 * 1000;
  mocks.credentials = [
    { ...connection, signInExpiresAt: new Date(Date.now() + 2.5 * day).toISOString() },
  ];
  await render();
  await act(async () => void (await flush()));
  expect(notice()).toMatch(/sign-in ends in 2 days\./);
  await press("Sign in again");
  expect(nav.openSettings).toHaveBeenCalledWith({ section: "models", provider: "anthropic" });
  await press("Dismiss notice");
  expect(notice()).toBeUndefined();

  mocks.credentials = [{ ...connection, reconnectRequired: true }];
  await render();
  await act(async () => void (await flush()));
  expect(notice()).toContain("sign-in expired.");
});

it("says who a message goes to and what a payment comes to before Review is open", async () => {
  const ask = {
    kind: "ask",
    status: "pending",
    approvalEffectId: "effect-1",
    text: "Pay on shop.example?",
  };
  mocks.messages.mockImplementation(async (input) =>
    JSON.stringify(input).includes("message-1")
      ? {
          messages: [
            {
              id: "message-1",
              blocks: [
                {
                  ...ask,
                  outgoingDraft: {
                    source: "Mail",
                    values: { kind: "email", to: "hello@studio.example", subject: "", body: "Hi" },
                    keys: { body: "body" },
                  },
                },
              ],
            },
          ],
        }
      : {
          messages: [
            {
              id: "message-2",
              blocks: [
                { ...ask, receipt: { items: [], amount: "$12.00", amountSource: "button" } },
              ],
            },
          ],
        },
  );
  queryClient.clear();
  show({ needsYou: [first, second] });
  await render();
  await act(async () => flush());
  const [send, pay] = [...host.querySelectorAll("main li")].map((item) => item.textContent);
  expect(send).toContain("hello@studio.example");
  expect(pay).toContain("shop.example");
  expect(pay).toContain("$12.00");
});

it("moves on after an answer, and stays closed once closed", async () => {
  show({ needsYou: [first, second] });
  await render();
  await act(async () => host.querySelector<HTMLElement>('[data-testid="review"]')?.click());
  expect(mocks.refresh).toHaveBeenCalled();
  // The answered one is still in the list until the next read.
  expect(review()).toBe("Second ask");
  await press("Close review");
  expect(host.querySelector("aside")).toBeNull();
});

it.each(["beside the list", "in a dialog"])("asks the next question %s", async (place) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const onClose = vi.fn();
  const draw = () =>
    place === "in a dialog" ? render(<ReviewDialog task={first} onClose={onClose} />) : render();
  const shown = () => document.querySelector(place === "in a dialog" ? '[role="dialog"]' : "aside");
  try {
    show({ needsYou: [first] });
    await draw();
    await act(async () => shown()!.querySelector<HTMLElement>('[data-testid="review"]')?.click());
    expect(shown()?.textContent).toContain("Test Agent is working on it");
    show({ working: [{ ...first, state: "working", waitingMessageId: null }] });
    await draw();
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    expect(shown()?.textContent).toContain("Test Agent is working on it");

    show({ needsYou: [{ ...first, title: "And the colour?", waitingMessageId: "message-3" }] });
    await draw();
    expect(shown()?.textContent).toContain("And the colour?");
    await act(async () => shown()!.querySelector<HTMLElement>('[data-testid="review"]')?.click());
    show(NONE);
    await draw();
    expect(shown()?.textContent).toContain("Nothing else needs you");
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => void (await vi.advanceTimersByTimeAsync(4_500)));
    if (place === "in a dialog") expect(onClose).toHaveBeenCalledOnce();
    else expect(shown()).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("leaves Review to a dialog where there is no room beside the list", async () => {
  wide = false;
  show({ needsYou: [first] });
  await render();
  expect(heading()).toBe("1 thing needs you");
  expect(host.querySelector("aside")).toBeNull();
});

it("shows a percent only when the agent reported one, and opens each task's chat", async () => {
  show({
    working: [
      task({ key: "ticket:1", title: "Reported", progress: 40, priority: "urgent" }),
      task({ key: "run:3", title: "Unreported", groupId: "group-1" }),
    ],
    done: Array.from({ length: 7 }, (_, index) =>
      task({ key: `run:done-${index}`, state: "done", title: `Finished ${index}` }),
    ),
  });
  await render();
  expect(heading()).toBe("Nothing needs you");
  const lines = [...host.querySelectorAll("section a")];
  expect(lines[0]?.textContent).toContain("40% done");
  expect(lines[0]?.textContent).toContain("Urgent");
  expect(lines[0]?.getAttribute("href")).toBe("/app/bot-1");
  expect(lines[1]?.textContent).not.toContain("%");
  expect(lines[1]?.getAttribute("href")).toBe("/app/g/group-1");
  expect(lines).toHaveLength(7);
  await press("Show 2 more");
  expect(host.querySelectorAll("section a")).toHaveLength(9);
});

it("says how long Allow all still runs, and nothing when it is off", async () => {
  show({ needsYou: [first] });
  await render();
  expect(host.textContent).not.toContain("Allowing all");
  mocks.allowAll.mockResolvedValueOnce({ active: true, until: "", remainingMs: 372 * 60_000 });
  await act(async () => queryClient.invalidateQueries({ queryKey: ["allowAll"] }));
  await act(async () => void (await flush()));
  expect(host.querySelector("main")?.textContent).toContain("Allowing all, 6 h 12 min left");
  expect(button("Stop allowing all")).toBeDefined();
  await act(async () => queryClient.invalidateQueries({ queryKey: ["allowAll"] }));
  await act(async () => void (await flush()));
  expect(host.textContent).not.toContain("Allowing all");
});

it("offers one Add task button on an empty day", async () => {
  await render();
  expect(heading()).toBe("What do you need done?");
  await press("Add task");
  expect(nav.openAddTask).toHaveBeenCalledWith();
});

it("says so while loading, and offers another try when the tasks cannot be read", async () => {
  show(NONE, { loading: true });
  await render();
  expect(host.querySelector('[role="status"]')).not.toBeNull();
  expect(button("Add task")).toBeUndefined();
  show(NONE, { error: new Error("down") });
  await render();
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  await press("Try again");
  expect(mocks.refresh).toHaveBeenCalledOnce();
});

it("asks for no news without a town, then shows three lines that open on their own", async () => {
  mocks.news.mockImplementation(async () => ({
    items: Array.from({ length: 5 }, (_, index) => ({
      id: `news-${index}`,
      title: `Headline ${index}`,
      source: "news.example",
      url: `https://news.example/${index}`,
      publishedAt: null,
    })),
  }));
  await render();
  expect(button("Add your town for local news")).toBeDefined();
  expect(mocks.news).not.toHaveBeenCalled();
  await act(async () => void homeNewsPlace.set("Exampletown"));
  await act(async () => void (await flush()));
  expect(mocks.news).toHaveBeenCalledWith({ place: "Exampletown" });
  const links = [...host.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')];
  expect(links).toHaveLength(3);
  expect(links[0]?.rel).toContain("noopener");
  expect(links[0]?.textContent).toContain("news.example");
});

it("shows and asks nothing about news while it is off in Labs", async () => {
  mocks.newsOn = false;
  homeNewsPlace.set("Exampletown");
  await render();
  await act(async () => void (await flush()));
  expect(mocks.news).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain("town");
});

it("shows nothing at all when the news cannot be fetched", async () => {
  mocks.news.mockRejectedValue(new Error("no such call"));
  homeNewsPlace.set("Elsewhere");
  await render();
  await act(async () => void (await flush()));
  expect(host.querySelector('a[target="_blank"]')).toBeNull();
  expect(host.textContent).not.toContain("town");
});

it("lists the menu in order, marks the page and counts what waits", async () => {
  show({ needsYou: [first] });
  await render(<HomeMenu apps={WORKSPACE_APPS} />, "/app/bot-1");
  const names = [...host.querySelectorAll("nav > button, nav > a")].map(
    (item) => item.getAttribute("aria-label") ?? item.textContent,
  );
  expect(names).toEqual([
    "Add task",
    "Today, 1 waiting for you",
    "Chats",
    "Screens",
    "Calendar",
    "All browsers",
    "Mail",
    "Tasks",
    "Lists",
    "Settings, Test Person",
  ]);
  const current = host.querySelectorAll('[aria-current="page"]');
  expect(current).toHaveLength(1);
  // Chats stays on the open chat instead of jumping to another one.
  expect(current[0]?.getAttribute("href")).toBe("/app/bot-1");
  await press("Settings, Test Person");
  expect(nav.openSettings).toHaveBeenCalledOnce();
});

it("offers a switch only to someone in several organizations", async () => {
  await render(<HomeMenu apps={[]} />);
  expect(host.querySelector('[data-slot="dropdown-menu-trigger"]')).toBeNull();
  mocks.organizations = [
    { id: "org-1", name: "First", hasUnread: false },
    { id: "org-2", name: "Second", hasUnread: true },
  ];
  await render(<HomeMenu apps={[]} />);
  expect(button("Switch organization, now First. Another one has unread chats.")).toBeDefined();
});
