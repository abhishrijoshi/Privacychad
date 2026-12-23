import { flush } from "@rakazo/core/test-async";
import * as SecureStore from "expo-secure-store";
import { beforeEach, expect, it, vi } from "vitest";

const app = vi.hoisted(() => ({ change: (_state: string) => {} }));
vi.mock("../platform/app-foreground", () => ({
  isForegroundState: (state: string) => state !== "background",
  subscribeAppState: (listener: (state: string) => void) => {
    app.change = listener;
    return () => {};
  },
}));

const KEY = "rakazo.homeNewsOpening";

beforeEach(() => {
  vi.resetModules();
});

it("counts one opening per start, however many screens ask", async () => {
  await SecureStore.setItemAsync(KEY, "6");
  const { newsOpening, startNewsOpenings } = await import("./news-opening");
  expect(newsOpening()).toBeNull();
  await Promise.all([startNewsOpenings(), startNewsOpenings()]);
  expect(newsOpening()).toBe(7);
  expect(await SecureStore.getItemAsync(KEY)).toBe("7");
});

it("counts coming back after a while, not a short look at an article", async () => {
  const { NEWS_AWAY_MS, newsOpening, startNewsOpenings } = await import("./news-opening");
  await startNewsOpenings();
  const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
  app.change("background");
  now.mockReturnValue(1_000_000 + NEWS_AWAY_MS - 1);
  app.change("active");
  await flush();
  expect(newsOpening()).toBe(1);
  app.change("background");
  now.mockReturnValue(1_000_000 + 3 * NEWS_AWAY_MS);
  app.change("active");
  await flush();
  expect(newsOpening()).toBe(2);
});
