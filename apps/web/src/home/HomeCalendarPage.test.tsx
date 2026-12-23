// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { CalendarEntry } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  notifications: { subscribe: vi.fn() },
  me: vi.fn(),
  bootstrap: vi.fn(),
  preferences: { update: vi.fn() },
  bots: { list: vi.fn() },
  home: { runs: vi.fn(async () => ({ runs: [] })) },
  runs: { list: vi.fn() },
  tickets: { list: vi.fn() },
  routines: { listForMentions: vi.fn() },
  calendar: { range: vi.fn() },
}));

vi.mock("../lib/query/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));
vi.mock("../pages/space/Calendar", () => ({
  CreateCalendarEntryDialog: ({ open }: { open: boolean }) => (open ? <p>new entry</p> : null),
  CalendarEntryDetailDialog: ({ entry }: { entry: CalendarEntry }) => <p>open {entry.id}</p>,
}));

import { setLabs } from "../lib/bootstrap";
import { HomeCalendarPage } from "./HomeCalendarPage";
import { HomeNavContext } from "./home-nav";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
i18n.loadAndActivate({ locale: "en", messages: {} });

const dentist: CalendarEntry = {
  id: "rec:1",
  source: "collection",
  title: "Dentist",
  startsAt: new Date(2026, 11, 30, 16).toISOString(),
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

let unmount = () => {};
async function mount() {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>
          <HomeNavContext
            value={{
              openAddTask: () => undefined,
              openReview: () => undefined,
              closeReview: () => undefined,
              reviewing: null,
              openSettings: () => undefined,
            }}
          >
            <HomeCalendarPage />
          </HomeNavContext>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  unmount = () => {
    act(() => root.unmount());
    container.remove();
  };
}
const button = (name: string) =>
  [...document.querySelectorAll("button")].find((item) =>
    (item.getAttribute("aria-label") ?? item.textContent ?? "").startsWith(name),
  );
async function press(name: string) {
  await vi.waitFor(() => expect(button(name)).toBeDefined());
  await act(async () => button(name)!.click());
}
const key = (name: string) =>
  act(async () => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
    );
  });
const focused = () => document.activeElement?.getAttribute("aria-label");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 23, 12) });
  vi.stubGlobal("matchMedia", () => new EventTarget());
  api.notifications.subscribe.mockReturnValue(
    (async function* () {
      await new Promise(() => {});
    })(),
  );
  api.bots.list.mockResolvedValue([{ id: "bot", name: "Helper", color: "" }]);
  api.runs.list.mockResolvedValue({ runs: [] });
  api.tickets.list.mockRejectedValue(new Error("off"));
  api.me.mockResolvedValue({ labs: [], labsAvailable: ["calendar"] });
  api.calendar.range.mockReset().mockResolvedValue([dentist]);
  act(() => setLabs(["calendar"]));
});
afterEach(() => {
  unmount();
  vi.useRealTimers();
});

it("moves between days with the arrows, also into another month", async () => {
  await mount();
  await vi.waitFor(() => expect(button("Wednesday, December 30, 2026, 1 thing")).toBeDefined());
  act(() => button("Wednesday, December 23, 2026")!.focus());
  await key("ArrowDown");
  expect(focused()).toBe("Wednesday, December 30, 2026, 1 thing");
  await press("Dentist");
  expect(document.body.textContent).toContain("open rec:1");
  act(() => button("Wednesday, December 30, 2026")!.focus());
  await key("ArrowRight");
  await key("ArrowRight");
  expect(focused()).toContain("Friday, January 1, 2027");
  expect(document.querySelector("h2")?.textContent).toBe("January 2027");
  await press("Today");
  expect(document.querySelector("h2")?.textContent).toBe("December");
});

it("keeps the month and the routines while the calendar is off, and turns it on", async () => {
  act(() => setLabs([]));
  api.routines.listForMentions.mockResolvedValue([
    {
      botId: "bot",
      routines: [
        {
          id: "r",
          botId: "bot",
          name: "Morning post",
          crons: ["0 9 * * *"],
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          active: true,
          nextRunAt: null,
          endsAt: null,
          createdAt: new Date(2026, 11, 1).toISOString(),
        },
      ],
    },
  ]);
  api.preferences.update.mockResolvedValue({ labs: ["calendar"], labsAvailable: ["calendar"] });
  await mount();
  await vi.waitFor(() => expect(button("Morning post")).toBeDefined());
  expect(api.calendar.range).not.toHaveBeenCalled();
  expect(button("Add to calendar")).toBeUndefined();
  expect(document.querySelector("[role=alert]")).toBeNull();
  await press("Turn on calendar");
  expect(api.preferences.update).toHaveBeenCalledWith({
    labToggle: { feature: "calendar", enabled: true },
  });
  await vi.waitFor(() => expect(button("Wednesday, December 30, 2026, 1 thing")).toBeDefined());
  await press("Add to calendar");
  expect(document.body.textContent).toContain("new entry");
});

it("offers another try when the calendar cannot be read", async () => {
  api.calendar.range.mockRejectedValueOnce(new Error("Could not reach the server"));
  await mount();
  await press("Try again");
  await vi.waitFor(() => expect(document.body.textContent).toContain("Nothing planned"));
  expect(document.querySelector("[role=alert]")).toBeNull();
});
