// @vitest-environment jsdom
import { flush } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  bots: [] as { id: string }[],
  navigation: {} as Record<string, unknown>,
  capabilities: vi.fn(),
  signal: undefined as (() => void) | undefined,
  spaceChanged: vi.fn(async () => {}),
}));
const me = { spaceId: "space-1", timezone: "UTC", locale: "en", labs: ["board"] };
vi.mock("../lib/query/query", () => {
  const read = (name: string, answer: () => unknown) => ({
    queryOptions: () => ({ queryKey: [name], queryFn: async () => answer() }),
    queryKey: () => [name],
    key: () => [name],
  });
  return {
    useQueryUserId: () => "user-1",
    useSpaceQueries: () => ({
      me: read("me", () => me),
      bots: { list: read("bots", () => mocks.bots) },
      spaces: { list: read("spaces", () => mocks.navigation) },
    }),
  };
});
vi.mock("../lib/query/rpc", () => ({ createSpaceRpc: () => ({}), selectedSpaceId: () => null }));
vi.mock("../lib/query/space-changes", () => ({ spaceChanged: mocks.spaceChanged }));
vi.mock("../lib/bootstrap", () => ({ applyAccountCapabilities: mocks.capabilities }));
vi.mock("../lib/spaces/organizations", () => ({ openOrganizationSpace: vi.fn() }));
vi.mock("../pages/shell/timezone-prompt", () => ({ TimezonePrompt: () => null }));
vi.mock("../pages/shell/use-reported-ui-locale", () => ({ useReportedUiLocale: () => {} }));
vi.mock("../pages/shell/use-browser-notifications", () => ({
  useBrowserNotifications: (
    _bots: unknown,
    _ref: unknown,
    { roster }: { roster: { changed: () => void } },
  ) => {
    mocks.signal = roster.changed;
  },
}));

import { HomeLive } from "./HomeLive";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

const navigation = (over: Record<string, unknown> = {}) => ({
  current: { groups: [] },
  spaces: [],
  firstBotDue: true,
  ...over,
});
function Address() {
  return <output>{useLocation().pathname}</output>;
}
async function openToday() {
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/app/today"]}>
          <HomeLive />
          <Address />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  for (let turn = 0; turn < 4; turn += 1) await act(async () => void (await flush()));
  return host.querySelector("output")?.textContent;
}

it.each([
  ["someone new to setting up their first agent", [], navigation(), "/onboarding"],
  ["nobody who has chatted before", [], navigation({ firstBotDue: false }), "/app/today"],
  [
    "nobody with chats in another Space",
    [],
    navigation({ spaces: [{ hasContent: true }] }),
    "/app/today",
  ],
  ["nobody with an agent", [{ id: "bot-1" }], navigation(), "/app/today"],
])("sends %s", async (_name, bots, answer, path) => {
  mocks.bots = bots;
  mocks.navigation = answer;
  expect(await openToday()).toBe(path);
});

it("applies the account's Labs, and reads the tasks again on the server's signal", async () => {
  mocks.bots = [{ id: "bot-1" }];
  await openToday();
  expect(mocks.capabilities).toHaveBeenCalledWith(me);
  mocks.spaceChanged.mockClear();
  await act(async () => mocks.signal?.());
  expect(mocks.spaceChanged.mock.calls.map(([kind]: unknown[]) => kind)).toEqual(["runs", "board"]);
});
