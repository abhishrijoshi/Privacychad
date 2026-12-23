import type { NewsHeadline, NewsSource } from "@rakazo/adapter-kit";
import { XMLParser } from "fast-xml-parser";
import { z } from "zod";
import type { ResolveHostname } from "../../../network/network-address.js";
import { httpsUrl, plainTitle } from "../../../news/news-text.js";
import { fetchSafeWebText } from "../../../web/web-ssrf.js";

const ENDPOINT = "https://news.google.com/rss/search";
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 2 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60_000;

const Feed = z.object({
  rss: z.object({ channel: z.object({ item: z.array(z.unknown()).default([]) }) }),
});
const Item = z.object({
  title: z.string(),
  link: z.string(),
  pubDate: z.string().optional(),
  source: z.string(),
});

/** Entities stay as written and are decoded per field, so a hostile feed cannot expand them. */
const parser = new XMLParser({
  processEntities: false,
  parseTagValue: false,
  isArray: (name) => name === "item",
});

/**
 * News search by Google News' public feed. Google allows it for personal, non-commercial use, so
 * an operator chooses it; it is never the default.
 */
export function createGoogleNews(
  options: { fetch?: typeof globalThis.fetch; resolveHostname?: ResolveHostname } = {},
): NewsSource {
  return {
    async headlines(place) {
      const response = await fetchSafeWebText(searchUrl(place), {
        ...options,
        timeoutMs: TIMEOUT_MS,
        maxBytes: MAX_BYTES,
        maxRedirects: 0,
        allowedPorts: [443],
        headers: { accept: "application/rss+xml" },
      });
      return readHeadlines(response.body, Date.now());
    },
  };
}

function searchUrl(place: string): string {
  const url = new URL(ENDPOINT);
  // Inside quotes everything is text, so the words typed cannot become search operators.
  url.searchParams.set("q", `"${place.replaceAll('"', " ")}" when:2d`);
  // Without an edition Google redirects to one it guesses from the server's address.
  url.searchParams.set("hl", "en-US");
  url.searchParams.set("gl", "US");
  url.searchParams.set("ceid", "US:en");
  return url.href;
}

function readHeadlines(body: string, now: number): NewsHeadline[] {
  const feed = Feed.safeParse(parser.parse(body));
  // A consent or "unusual traffic" page is not a feed with nothing in it.
  if (!feed.success) throw new Error("The news search did not answer with a feed");
  return feed.data.rss.channel.item.flatMap((entry) => {
    const item = Item.safeParse(entry);
    if (!item.success) return [];
    const url = httpsUrl(item.data.link);
    const source = plainTitle(item.data.source).slice(0, 120);
    // Google ends every title with its publisher, which is shown beside it already.
    const ending = ` - ${source}`;
    const titled = ` ${plainTitle(item.data.title)}`;
    const title = (titled.endsWith(ending) ? titled.slice(0, -ending.length) : titled).trim();
    if (!url || !source || !title) return [];
    const at = Date.parse(item.data.pubDate ?? "");
    if (at < now - 3 * DAY_MS || at > now + DAY_MS) return [];
    return [
      {
        title,
        source,
        url: url.href,
        publishedAt: Number.isNaN(at) ? null : new Date(at).toISOString(),
      },
    ];
  });
}
