// @vitest-environment jsdom

import type { Bot, CalendarEntry } from "@rakazo/contracts";
import { flush } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HomeData } from "../../../lib/home/use-home-data";
import { CalendarContent } from "./CalendarContent";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Answers = Record<string, (input: unknown) => unknown>;
const app = vi.hoisted(() => ({
  answers: {} as Answers,
  alert: vi.fn(),
  push: vi.fn(),
  nav: { openChat: vi.fn(), openReview: vi.fn() },
  client: null as unknown as QueryClient,
}));

vi.mock("expo-router", () => ({
  useIsFocused: () => true,
  useRouter: () => ({ push: app.push }),
}));
vi.mock("react-native", () => {
  type Props = {
    children?: ReactNode;
    accessibilityLabel?: string;
    accessibilityRole?: string;
    accessibilityState?: { selected?: boolean };
    onPress?: () => void;
  };
  const View = ({ children }: Props) => <div>{children}</div>;
  return {
    ActivityIndicator: () => <div role="progressbar" />,
    Alert: { alert: app.alert },
    I18nManager: { isRTL: false },
    Pressable: ({ children, onPress, accessibilityLabel, accessibilityState }: Props) => (
      <button
        type="button"
        aria-label={accessibilityLabel}
        aria-pressed={accessibilityState?.selected}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    StyleSheet: { create: (styles: unknown) => styles },
    Text: View,
    View,
  };
});
vi.mock("../ui", () => {
  const Button = ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" aria-label={label} onClick={onPress} />
  );
  return {
    HomeButton: Button,
    HomeIconButton: Button,
    HomeText: ({
      children,
      accessibilityRole,
    }: {
      children?: ReactNode;
      accessibilityRole?: string;
    }) => (accessibilityRole === "header" ? <h1>{children}</h1> : <p>{children}</p>),
  };
});
vi.mock("../../bots/bot-avatar", () => ({ BotAvatar: () => null }));
vi.mock("../../native/native-symbol", () => ({ NativeSymbol: () => null }));
vi.mock("../../../lib/api/roster-signals", () => ({ useSpaceChanges: () => undefined }));
vi.mock("../../../lib/api/user-error", () => ({ errorText: (error: Error) => error.message }));
vi.mock("../../../lib/home/home-nav", () => ({ useHomeNav: () => app.nav }));
vi.mock("../../../lib/home/use-home-look", () => ({
  useGlass: () => false,
  useHomePalette: () => ({ glass: {} }),
}));
vi.mock("../../../lib/i18n/i18n", () => ({ useDateLocale: () => "en-US" }));
vi.mock("../../../lib/inbox/use-inbox-day", () => ({
  useInboxDay: () => new Date(2026, 11, 23).getTime(),
}));
vi.mock("../../../lib/native/haptics", () => ({ hapticSelection: () => undefined }));
vi.mock("../../../lib/query/settings-target", () => ({ ACCOUNT_SETTINGS: { scope: "account" } }));
vi.mock("../../../lib/query/query", () => {
  const answer = async (proc: string, input: unknown) => {
    const reply = app.answers[proc];
    if (!reply) throw new Error(`unexpected ${proc}`);
    return reply(input);
  };
  const read = (proc: string, input?: unknown) => ({
    queryKey: [proc, input ?? {}],
    queryFn: () => answer(proc, input),
  });
  return {
    rpcQuery: read,
    accountRpcQuery: read,
    get queryClient() {
      return app.client;
    },
    refreshRpcQueries: (proc: string) => app.client.invalidateQueries({ queryKey: [proc] }),
    useSave: (options: {
      save: (input: unknown, send: typeof answer) => Promise<unknown>;
      onSaved?: () => void;
    }) => ({
      pending: false,
      run: (input: unknown) => void options.save(input, answer).then(() => options.onSaved?.()),
    }),
  };
});

const entry: CalendarEntry = {
  id: "rec:1",
  source: "collection",
  title: "Dentist",
  startsAt: new Date(2026, 11, 26, 16).toISOString(),
  endsAt: null,
  allDay: false,
  status: "planned",
  notes: null,
  editable: true,
  collectionId: "c",
  recordId: "1",
  routineId: null,
  botId: null,
  meetingSessionId: null,
};
const data = {
  bots: [{ id: "bot", name: "Helper" } as Bot],
  tasks: { needsYou: [], working: [], waiting: [], done: [] },
} as unknown as HomeData;
const routine = {
  id: "r",
  botId: "bot",
  name: "Morning post",
  crons: ["0 9 * * *"],
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  active: true,
  nextRunAt: null,
  endsAt: null,
  createdAt: new Date(2026, 11, 1).toISOString(),
};

let unmount = () => {};
async function mount() {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <QueryClientProvider client={app.client}>
        <CalendarContent data={data} onClose={() => undefined} />
      </QueryClientProvider>,
    ),
  );
  await act(flush);
  unmount = () => {
    act(() => root.unmount());
    container.remove();
  };
}
const button = (label: string) =>
  [...document.querySelectorAll("button")].find((item) =>
    item.getAttribute("aria-label")?.startsWith(label),
  );
const headline = () => document.querySelector("h1")?.textContent;
async function press(label: string) {
  await vi.waitFor(() => expect(button(label)).toBeDefined());
  await act(async () => button(label)!.click());
  await act(flush);
}

beforeEach(() => {
  app.client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  app.answers = {
    me: () => ({ labs: ["calendar"], labsAvailable: ["calendar"] }),
    "calendar/range": () => [entry],
    "routines/listForMentions": () => [{ botId: "bot", routines: [routine] }],
    "tickets/list": () => {
      throw Object.assign(new Error("off"), { code: "NOT_FOUND" });
    },
  };
});
afterEach(() => {
  unmount();
  app.alert.mockReset();
});

it("shows a day's things and opens one with what can be done to it", async () => {
  await mount();
  await vi.waitFor(() => expect(headline()).toBe("Nothing planned"));
  expect(button("Today, Wednesday, December 23, 2026, Nothing planned")).toBeDefined();
  await press("Saturday, December 26, 2026, 1 thing");
  await vi.waitFor(() => expect(headline()).toBe("1 thing that day"));
  await press("Dentist, From your calendar, 4:00");
  const [title, , buttons] = app.alert.mock.calls[0]!;
  expect(title).toBe("Dentist");
  expect(buttons.map((item: { text: string }) => item.text)).toEqual([
    "Mark done",
    "Delete",
    "Close",
  ]);
});

it("keeps the month and the routines while the calendar is off, and turns it on", async () => {
  let labs: string[] = [];
  app.answers.me = () => ({ labs, labsAvailable: ["calendar"] });
  app.answers["preferences/update"] = (input) => {
    expect(input).toEqual({ labToggle: { feature: "calendar", enabled: true } });
    labs = ["calendar"];
    return { labs, labsAvailable: ["calendar"] };
  };
  await mount();
  await vi.waitFor(() => expect(headline()).toBe("1 thing today"));
  expect(button("Morning post, Routine, Helper, 9:00")).toBeDefined();
  expect(button("Open full calendar")).toBeUndefined();
  await press("Turn on calendar");
  await vi.waitFor(() => expect(button("Saturday, December 26, 2026, 1 thing")).toBeDefined());
  expect(button("Turn on calendar")).toBeUndefined();
  expect(button("Open full calendar")).toBeDefined();
});

it("treats a refused calendar as off, never as an error", async () => {
  app.answers["calendar/range"] = () => {
    throw Object.assign(new Error("Calendar is not enabled"), { code: "FORBIDDEN" });
  };
  await mount();
  await vi.waitFor(() => expect(button("Turn on calendar")).toBeDefined());
  expect(button("Try again")).toBeUndefined();
  expect(document.body.textContent).not.toContain("not enabled");
});

it("offers another try when the calendar cannot be read", async () => {
  app.answers["calendar/range"] = () => {
    throw new Error("Could not reach the server");
  };
  await mount();
  await vi.waitFor(() => expect(headline()).toBe("Could not load calendar"));
  app.answers["calendar/range"] = () => [];
  await press("Try again");
  await vi.waitFor(() => expect(headline()).toBe("Nothing planned"));
});
