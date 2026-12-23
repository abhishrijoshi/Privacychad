// @vitest-environment jsdom
import { flush } from "@rakazo/core/test-async";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { NavigateFunction } from "react-router-dom";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ labs: [] as string[], shellMounts: 0 }));
vi.mock("../lib/bootstrap", () => ({ getLabs: () => state.labs, subscribeLabs: () => () => {} }));
vi.mock("../lib/auth/auth", () => ({
  authClient: {
    useSession: () => ({
      isPending: false,
      data: { user: { id: "user-1", name: "Test Person" } },
      error: null,
      refetch: vi.fn(),
    }),
  },
}));
vi.mock("../lib/calls/call-session", () => ({ syncCallIdentity: vi.fn() }));
vi.mock("../lib/platform/performance", () => ({ markOnce: () => {}, markAfterPaint: () => {} }));
vi.mock("../lib/query/rpc", () => ({
  rpc: { analytics: { screen: async () => ({ ok: true }) } },
  selectedSpaceId: () => null,
}));
vi.mock("../lib/spaces/organizations", () => ({
  useOrganizations: () => ({ organizations: [], activeOrganizationId: null }),
  switchOrganization: vi.fn(),
}));
vi.mock("../components/billing/SubscriptionGate", () => ({
  SubscriptionGate: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../components/call/CallLayout", async () => {
  const { Outlet } = await import("react-router-dom");
  return { CallLayout: () => <Outlet /> };
});
vi.mock("../components/messages/markdown-link-prompt", () => ({
  MarkdownLinkPrompt: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../pages/Shell", async () => {
  const { useEffect } = await import("react");
  return {
    ShellPage: () => {
      useEffect(() => {
        state.shellMounts += 1;
      }, []);
      return <p>Shell page</p>;
    },
  };
});
vi.mock("../pages/space/AllBrowsers", () => ({ AllBrowsersPage: () => <p>Browsers page</p> }));
vi.mock("../pages/space/Calendar", () => ({ CalendarPage: () => <p>Classic calendar</p> }));
vi.mock("../pages/space/Artifacts", () => ({ ArtifactsPage: () => <p>Artifacts page</p> }));
vi.mock("./TodayPage", () => ({ TodayPage: () => <p>Today page</p> }));
vi.mock("./ScreensPage", () => ({ ScreensPage: () => <p>Screens page</p> }));
vi.mock("./HomeCalendarPage", () => ({ HomeCalendarPage: () => <p>New calendar</p> }));
vi.mock("./HomeLive", () => ({ HomeLive: () => null }));
vi.mock("./use-home-data", () => ({
  useHomeData: () => ({
    tasks: { needsYou: [], working: [], waiting: [], done: [] },
    bots: [],
    refresh: async () => {},
  }),
}));

import { App } from "../App";
import { uiDesignPreference } from "../lib/preferences/ui-design";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let navigate: NavigateFunction;
let url: string;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => new EventTarget());
  state.labs = [];
  state.shellMounts = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function Address() {
  const { pathname, search } = useLocation();
  navigate = useNavigate();
  url = pathname + search;
  return null;
}
async function settle() {
  for (let turn = 0; turn < 4; turn += 1) await act(async () => void (await flush()));
}
async function open(path: string) {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Address />
        <App />
      </MemoryRouter>,
    ),
  );
  await settle();
}
const page = () => host.querySelector("p")?.textContent;
const menu = () => host.querySelector('[data-testid="home-menu"]');

it.each([
  ["/", "/app/today", "Today page"],
  ["/sign-in", "/app/today", "Today page"],
  ["/sign-in?next=%2Fapp%2Fbot-1", "/app/bot-1", "Shell page"],
  ["/app", "/app", "Shell page"],
  ["/app/bot-1", "/app/bot-1", "Shell page"],
  ["/app/g/group-1?m=message-1", "/app/g/group-1?m=message-1", "Shell page"],
  ["/app/screens", "/app/screens", "Screens page"],
  ["/app/calendar", "/app/calendar", "New calendar"],
  ["/app/browsers", "/app/browsers", "Browsers page"],
  ["/app/artifacts", "/app/artifacts", "Artifacts page"],
])("in the Today design %s opens %s inside its menu", async (from, to, text) => {
  uiDesignPreference.set("home");
  await open(from);
  expect(url).toBe(to);
  expect(page()).toBe(text);
  expect(menu()).not.toBeNull();
});

it.each([
  ["/", "/app", "Shell page"],
  ["/app/today", "/app", "Shell page"],
  ["/app/screens", "/app", "Shell page"],
  ["/app/browsers", "/app/browsers", "Browsers page"],
  ["/app/artifacts", "/app/artifacts", "Artifacts page"],
  // With the calendar off, its address stays a chat's, as it was.
  ["/app/calendar", "/app/calendar", "Shell page"],
])("in the classic design %s opens %s without the menu", async (from, to, text) => {
  uiDesignPreference.set("classic");
  await open(from);
  expect(url).toBe(to);
  expect(page()).toBe(text);
  expect(menu()).toBeNull();
});

it("keeps the classic calendar and rail where the calendar is on", async () => {
  state.labs = ["calendar"];
  uiDesignPreference.set("classic");
  await open("/app/calendar");
  expect(page()).toBe("Classic calendar");
  expect(host.querySelector('[data-testid="app-rail"]')).not.toBeNull();
});

it("changes the frame at once without losing the page inside it", async () => {
  uiDesignPreference.set("home");
  await open("/app/bot-1?settings=general");
  await act(async () => void uiDesignPreference.set("classic"));
  expect(menu()).toBeNull();
  await act(async () => void uiDesignPreference.set("home"));
  expect(menu()).not.toBeNull();
  expect(url).toBe("/app/bot-1?settings=general");
  expect(state.shellMounts).toBe(1);
});

it("returns from Settings to the page they were opened on, unless a chat was opened there", async () => {
  uiDesignPreference.set("home");
  const openSettings = async () => {
    const button = host.querySelector<HTMLButtonElement>('button[aria-label^="Settings"]');
    await act(async () => button?.click());
    expect(url).toBe("/app?settings=account");
    // The shell names the chat it opened and keeps Settings over it.
    await act(async () => void navigate("/app/bot-1?settings=account", { replace: true }));
  };
  await open("/app/screens");
  await openSettings();
  await act(async () => void navigate("/app/bot-1", { replace: true }));
  await settle();
  expect(url).toBe("/app/screens");

  await openSettings();
  await act(async () => void navigate("/app/bot-2", { replace: true }));
  await settle();
  expect(url).toBe("/app/bot-2");
});
