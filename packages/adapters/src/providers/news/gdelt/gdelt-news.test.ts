import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGdeltNews } from "./gdelt-news.js";

const resolveHostname = async () => [{ address: "203.0.113.10", family: 4 as const }];
const article = (patch: Record<string, unknown> = {}) => ({
  title: "Bridge opens",
  url: "https://www.example.com/bridge",
  seendate: "20270110T110000Z",
  domain: "example.com",
  language: "English",
  ...patch,
});
const answer = (articles: unknown[]) => Response.json({ articles });
type Fetch = (url: string, init: RequestInit) => Promise<Response>;
const newsFrom = (fetcher: Fetch, timeoutMs?: number) =>
  createGdeltNews({ fetch: fetcher as typeof fetch, resolveHostname, timeoutMs });

describe("GDELT news", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.parse("2027-01-10T12:00:00Z") });
  });
  afterEach(() => vi.useRealTimers());

  it("sends the place as a quoted phrase and nothing about who asks", async () => {
    const fetcher = vi.fn<Fetch>(async () => answer([]));
    await newsFrom(fetcher).headlines('lisbon" OR domain:evil.example');
    const [url, init] = fetcher.mock.calls[0]!;
    const sent = new URL(url);
    expect(sent.origin + sent.pathname).toBe("https://api.gdeltproject.org/api/v2/doc/doc");
    expect(Object.fromEntries(sent.searchParams)).toEqual({
      query: '"lisbon  OR domain:evil.example"',
      mode: "artlist",
      format: "json",
      sort: "datedesc",
      timespan: "2d",
      maxrecords: "75",
    });
    expect(Object.keys(init.headers ?? {}).sort()).toEqual(["accept", "user-agent"]);
    expect(init.body).toBeUndefined();
  });

  it("reads plain titles and names the site the link goes to", async () => {
    const news = newsFrom(async () =>
      answer([
        article({
          title: "Mayor <b>opens</b> bridge , says \u202eit&#39;s\u0007 done &amp; dusted",
          domain: "somewhere-else.example",
        }),
      ]),
    );
    expect(await news.headlines("lisbon")).toEqual([
      {
        title: "Mayor opens bridge, says it's done & dusted",
        source: "example.com",
        url: "https://www.example.com/bridge",
        publishedAt: "2027-01-10T11:00:00.000Z",
      },
    ]);
  });

  it("drops what is not a recent https article", async () => {
    const news = newsFrom(async () =>
      answer([
        null,
        "text",
        article({ title: 7 }),
        article({ title: "<br>" }),
        article({ url: "http://example.com/plain" }),
        article({ url: "javascript:alert(1)" }),
        article({ url: "https://user:pass@example.com/" }),
        article({ seendate: "20260110T110000Z" }),
        article({ title: "No date", seendate: "yesterday" }),
      ]),
    );
    expect(await news.headlines("lisbon")).toEqual([
      expect.objectContaining({ title: "No date", publishedAt: null }),
    ]);
  });

  it("reads an answer with nothing in it, and one whose titles break its JSON", async () => {
    expect(await newsFrom(async () => new Response("{}")).headlines("lisbon")).toEqual([]);
    const broken = JSON.stringify({ articles: [article({ title: "HERE" })] }).replace(
      "HERE",
      'It\\\'s \\"on\\"\tnow',
    );
    expect((await newsFrom(async () => new Response(broken)).headlines("lisbon"))[0]?.title).toBe(
      'It\'s "on" now',
    );
  });

  it.each([
    ["a sentence", () => new Response("The specified phrase is too short.")],
    ["another shape", () => Response.json({ articles: "none" })],
    ["a huge answer", () => new Response("x".repeat(600 * 1024))],
    ["a redirect", () => Response.redirect("https://example.com/", 302)],
    ["a server error", () => new Response("", { status: 500 })],
  ])("fails on %s", async (_name, reply) => {
    await expect(newsFrom(async () => reply()).headlines("lisbon")).rejects.toThrow();
  });

  it("gives up on a server that does not answer", async () => {
    vi.useRealTimers();
    const news = newsFrom(() => new Promise<Response>(() => undefined), 20);
    await expect(news.headlines("lisbon")).rejects.toThrow();
  });

  it("asks at most once every six seconds, and refuses a lookup that would wait too long", async () => {
    const asked: number[] = [];
    const start = Date.now();
    const news = newsFrom(async () => {
      asked.push(Date.now() - start);
      return answer([]);
    });
    const lookups = ["a", "b", "c"].map((place) => news.headlines(place));
    await expect(news.headlines("d")).rejects.toThrow("waiting");
    await vi.advanceTimersByTimeAsync(12_000);
    await Promise.all(lookups);
    expect(asked).toEqual([0, 6_000, 12_000]);
  });

  it("stays away for a while after being told there were too many requests", async () => {
    const fetcher = vi.fn<Fetch>(async () => new Response("", { status: 429 }));
    const news = newsFrom(fetcher);
    await expect(news.headlines("lisbon")).rejects.toThrow();
    await expect(news.headlines("lisbon")).rejects.toThrow("waiting");
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
