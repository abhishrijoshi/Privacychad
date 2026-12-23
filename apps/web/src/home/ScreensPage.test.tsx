// @vitest-environment jsdom

import { flush } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

const bot = (id: string, name: string) => ({ id, name, color: "#5B9A8B", archivedAt: null });
const browser = (botId: string, open: boolean, sites: string[]) => ({
  botId,
  open,
  tabs: sites.map((site) => ({ id: open ? "ABCDEF01" : null, title: "", site })),
});
const ticket = (id: string, title: string, botId: string, status: string, progress?: number) => ({
  id,
  title,
  status,
  progress,
  assigneeBotId: botId,
  priority: "normal",
  updatedAt: "2026-01-01T00:00:00.000Z",
});
const api = vi.hoisted(() => ({
  bots: { list: vi.fn() },
  tickets: { list: vi.fn() },
  runs: { list: vi.fn(async () => ({ runs: [] })) },
  computer: { browsers: vi.fn(), browserTabImage: vi.fn(async () => ({ image: null })) },
  notifications: { subscribe: vi.fn(() => new Promise(() => undefined)) },
}));
vi.mock("../lib/query/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));

import type { HomeNav } from "./home-nav";
import { HomeNavContext } from "./home-nav";
import { ScreensPage } from "./ScreensPage";

it("counts the screens that are open and offers Review on the one that needs the person", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ addEventListener() {}, removeEventListener() {} }));
  api.bots.list.mockResolvedValue([
    bot("a", "Ada"),
    bot("b", "Bo"),
    bot("c", "Cy"),
    bot("d", "Di"),
  ]);
  api.tickets.list.mockResolvedValue({
    tickets: [
      ticket("1", "Find a hotel", "a", "doing", 50),
      ticket("2", "Send an invoice", "b", "review"),
    ],
  });
  api.computer.browsers.mockResolvedValue([
    browser("a", true, ["stay.example"]),
    browser("b", true, ["mail.example"]),
    browser("c", false, ["shop.example"]),
    browser("d", true, []),
  ]);
  const openReview = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <HomeNavContext value={{ openReview } as unknown as HomeNav}>
            <ScreensPage />
          </HomeNavContext>
        </QueryClientProvider>
      </MemoryRouter>,
    ),
  );
  await act(async () => {
    await flush();
    await flush();
  });
  expect(container.querySelector("h1")?.textContent).toBe("2 screens open");
  const tiles = [...container.querySelectorAll("li a")].map((link) => [
    link.getAttribute("aria-label"),
    link.getAttribute("href"),
  ]);
  expect(tiles).toEqual([
    ["Watch Ada’s screen: Find a hotel, 50% done", "/app/a?computer=open"],
    ["Watch Cy’s screen: shop.example, Not working now", "/app/c?computer=open"],
  ]);
  await act(async () => container.querySelector("button")!.click());
  expect(openReview).toHaveBeenCalledWith(expect.objectContaining({ key: "ticket:2" }));
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
