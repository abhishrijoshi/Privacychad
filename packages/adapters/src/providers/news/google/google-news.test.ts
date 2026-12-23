import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGoogleNews } from "./google-news.js";

const resolveHostname = async () => [{ address: "203.0.113.10", family: 4 as const }];
type Fetch = (url: string, init: RequestInit) => Promise<Response>;
const newsFrom = (fetcher: Fetch) =>
  createGoogleNews({ fetch: fetcher as typeof fetch, resolveHostname });
const item = (patch: Record<string, string> = {}) => {
  const fields = {
    title: "Bridge opens - The Post",
    link: "https://news.google.com/rss/articles/abc?oc=5",
    pubDate: "Sun, 10 Jan 2027 11:00:00 GMT",
    source: "The Post",
    ...patch,
  };
  return `<item><title>${fields.title}</title><link>${fields.link}</link><pubDate>${fields.pubDate}</pubDate><source url="https://post.example">${fields.source}</source></item>`;
};
const feed = (...items: string[]) =>
  new Response(
    `<?xml version="1.0"?><rss version="2.0"><channel><title>Google News</title>${items.join("")}</channel></rss>`,
  );

describe("Google News", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.parse("2027-01-10T12:00:00Z") });
  });
  afterEach(() => vi.useRealTimers());

  it("sends the place as a quoted phrase and nothing about who asks", async () => {
    const fetcher = vi.fn<Fetch>(async () => feed());
    expect(await newsFrom(fetcher).headlines('lisbon" OR site:evil.example')).toEqual([]);
    const [url, init] = fetcher.mock.calls[0]!;
    const sent = new URL(url);
    expect(sent.origin + sent.pathname).toBe("https://news.google.com/rss/search");
    expect(Object.fromEntries(sent.searchParams)).toEqual({
      q: '"lisbon  OR site:evil.example" when:2d',
      hl: "en-US",
      gl: "US",
      ceid: "US:en",
    });
    expect(Object.keys(init.headers ?? {}).sort()).toEqual(["accept", "user-agent"]);
  });

  it("reads one story, naming its publisher once", async () => {
    const news = newsFrom(async () =>
      feed(item({ title: "Mayor&apos;s bridge &amp; road open - A &amp; B", source: "A &amp; B" })),
    );
    expect(await news.headlines("lisbon")).toEqual([
      {
        title: "Mayor's bridge & road open",
        source: "A & B",
        url: "https://news.google.com/rss/articles/abc?oc=5",
        publishedAt: "2027-01-10T11:00:00.000Z",
      },
    ]);
  });

  it("drops what is not a recent https article", async () => {
    const news = newsFrom(async () =>
      feed(
        item({ link: "javascript:alert(1)" }),
        item({ link: "http://example.com/" }),
        item({ title: " - The Post" }),
        item({ pubDate: "Sat, 10 Jan 2026 11:00:00 GMT" }),
        item({ title: "2027", pubDate: "yesterday" }),
      ),
    );
    expect(await news.headlines("lisbon")).toEqual([
      expect.objectContaining({ title: "2027", publishedAt: null }),
    ]);
  });

  it.each([
    ["a web page", () => new Response("<html><body>Unusual traffic</body></html>")],
    ["a redirect", () => Response.redirect("https://consent.google.com/", 302)],
    ["a refusal", () => new Response("", { status: 429 })],
  ])("fails on %s", async (_name, reply) => {
    await expect(newsFrom(async () => reply()).headlines("lisbon")).rejects.toThrow();
  });
});
