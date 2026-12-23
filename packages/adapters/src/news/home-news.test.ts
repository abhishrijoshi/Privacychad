import type { NewsHeadline } from "@rakazo/adapter-kit";
import { HOME_NEWS_MAX_ITEMS } from "@rakazo/contracts";
import { deferred } from "@rakazo/core/test-async";
import { describe, expect, it, vi } from "vitest";
import { createHomeNews, HomeNewsUnavailableError } from "./home-news.js";

const MINUTE = 60_000;
const headline = (title: string, patch: Partial<NewsHeadline> = {}): NewsHeadline => ({
  title,
  source: "example.com",
  url: `https://example.com/${encodeURIComponent(title)}`,
  publishedAt: "2027-01-10T11:00:00.000Z",
  ...patch,
});

function setup(answer: NewsHeadline[] = [headline("One")]) {
  let time = Date.parse("2027-01-10T12:00:00Z");
  const headlines = vi.fn(async (_place: string) => answer);
  return {
    headlines,
    news: createHomeNews({ headlines }, () => time),
    pass: (ms: number) => {
      time += ms;
    },
  };
}

describe("home news", () => {
  it("tells the source the place's words alone and keeps its answer for half an hour", async () => {
    const { news, headlines, pass } = setup();
    const first = await news.about("user-1", ' São "Paulo",  Brazil ');
    expect(await news.about("user-2", "são paulo brazil")).toEqual(first);
    expect(headlines.mock.calls).toEqual([["são paulo brazil"]]);
    pass(30 * MINUTE);
    await news.about("user-2", "São Paulo, Brazil");
    expect(headlines).toHaveBeenCalledTimes(2);
  });

  it("leaves a source that failed alone for a while without using up searches", async () => {
    const { news, headlines, pass } = setup();
    headlines.mockRejectedValueOnce(new Error("timeout"));
    for (let ask = 0; ask < 15; ask += 1)
      await expect(news.about("user-1", "Lisbon")).rejects.toThrow(HomeNewsUnavailableError);
    expect(headlines).toHaveBeenCalledOnce();
    pass(2 * MINUTE);
    expect(await news.about("user-1", "Lisbon")).toHaveLength(1);
  });

  it("shares one search between people who ask at the same time", async () => {
    const { news, headlines } = setup();
    const answer = deferred<NewsHeadline[]>();
    headlines.mockReturnValueOnce(answer.promise);
    const both = Promise.all([news.about("user-1", "Lisbon"), news.about("user-2", "lisbon")]);
    answer.resolve([headline("One")]);
    const [first, second] = await both;
    expect(first).toEqual(second);
    expect(headlines).toHaveBeenCalledOnce();
  });

  it("lists the newest first and a shared story once", async () => {
    const { news } = setup([
      headline("Undated", { publishedAt: null }),
      headline("Bridge opens", { publishedAt: "2027-01-10T09:00:00.000Z" }),
      headline("BRIDGE  opens!", { publishedAt: "2027-01-10T10:00:00.000Z" }),
      headline("Unsafe", { url: "http://example.com/" }),
      ...Array.from({ length: 40 }, (_, index) =>
        headline(`Old ${index}`, { publishedAt: "2027-01-09T10:00:00.000Z" }),
      ),
    ]);
    const items = await news.about("user-1", "Lisbon");
    expect(items).toHaveLength(HOME_NEWS_MAX_ITEMS);
    expect(items.slice(0, 2).map((item) => item.title)).toEqual(["BRIDGE  opens!", "Old 0"]);
    expect(items.some((item) => item.title === "Unsafe")).toBe(false);
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
  });

  it("falls back to the last answer for a day, and otherwise says news is unavailable", async () => {
    const { news, headlines, pass } = setup();
    const items = await news.about("user-1", "Lisbon");
    headlines.mockRejectedValue(new Error("down"));
    pass(60 * MINUTE);
    expect(await news.about("user-1", "Lisbon")).toEqual(items);
    pass(24 * 60 * MINUTE);
    await expect(news.about("user-1", "Lisbon")).rejects.toBeInstanceOf(HomeNewsUnavailableError);
  });

  it("forgets the oldest place past two hundred", async () => {
    const { news, headlines } = setup();
    for (let index = 0; index <= 200; index += 1)
      await news.about(`user-${index}`, `Town ${index}`);
    headlines.mockClear();
    await news.about("user-x", "Town 1");
    expect(headlines).not.toHaveBeenCalled();
    await news.about("user-x", "Town 0");
    expect(headlines).toHaveBeenCalledOnce();
  });

  it("limits the searches one person causes, not the answers they read", async () => {
    const { news, pass } = setup();
    for (let index = 0; index < 10; index += 1) await news.about("user-1", `Town ${index}`);
    await expect(news.about("user-1", "Lisbon")).rejects.toMatchObject({
      kind: "TOO_MANY_REQUESTS",
    });
    await expect(news.about("user-1", "Town 1")).resolves.toHaveLength(1);
    await expect(news.about("user-2", "Lisbon")).resolves.toHaveLength(1);
    pass(10 * MINUTE);
    await expect(news.about("user-1", "Porto")).resolves.toHaveLength(1);
  });

  it("refuses text that names no place", async () => {
    const { news, headlines } = setup();
    await expect(news.about("user-1", '"" 42')).rejects.toMatchObject({ kind: "BAD_REQUEST" });
    expect(headlines).not.toHaveBeenCalled();
  });
});
