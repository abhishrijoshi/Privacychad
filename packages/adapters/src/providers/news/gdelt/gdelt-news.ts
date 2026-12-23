import type { NewsHeadline, NewsSource } from "@rakazo/adapter-kit";
import { decodeHtmlEntities } from "@rakazo/contracts";
import { abortableDelay } from "@rakazo/core";
import { z } from "zod";
import type { ResolveHostname } from "../../../network/network-address.js";
import { fetchSafeWebText, WebHttpError } from "../../../web/web-ssrf.js";

const ENDPOINT = "https://api.gdeltproject.org/api/v2/doc/doc";
const TIMEOUT_MS = 8_000;
const MAX_BYTES = 512 * 1024;
const MAX_RECORDS = 75;
const DAY_MS = 24 * 60 * 60_000;
/** GDELT allows one request every five seconds; the rest is room for uneven network delays. */
const REQUEST_GAP_MS = 6_000;
/** A lookup that would wait longer than this for its turn fails instead. */
const MAX_WAIT_MS = 12_000;
/** How long to stay away after GDELT says there were too many requests. */
const REFUSED_PAUSE_MS = 60_000;

const Answer = z.object({ articles: z.array(z.unknown()).default([]) });
const Article = z.object({ title: z.string(), url: z.string(), seendate: z.string().optional() });

/** News search by GDELT (https://www.gdeltproject.org/): open data, free for any use with credit. */
export function createGdeltNews(
  options: {
    fetch?: typeof globalThis.fetch;
    resolveHostname?: ResolveHostname;
    timeoutMs?: number;
  } = {},
): NewsSource {
  let nextRequestAt = 0;
  return {
    async headlines(place) {
      const wait = Math.max(0, nextRequestAt - Date.now());
      if (wait > MAX_WAIT_MS) throw new Error("Too many news searches are waiting");
      nextRequestAt = Date.now() + wait + REQUEST_GAP_MS;
      if (wait) await abortableDelay(wait);
      const response = await fetchSafeWebText(searchUrl(place), {
        fetch: options.fetch,
        resolveHostname: options.resolveHostname,
        timeoutMs: options.timeoutMs ?? TIMEOUT_MS,
        maxBytes: MAX_BYTES,
        maxRedirects: 0,
        allowedPorts: [443],
        headers: { accept: "application/json" },
      }).catch((error: unknown) => {
        if (error instanceof WebHttpError && error.status === 429)
          nextRequestAt = Date.now() + Math.max(REFUSED_PAUSE_MS, error.retryAfterMs ?? 0);
        throw error;
      });
      return readHeadlines(response.body, Date.now());
    },
  };
}

function searchUrl(place: string): string {
  const url = new URL(ENDPOINT);
  // Inside quotes everything is text, so the words typed cannot become search operators.
  url.searchParams.set("query", `"${place.replaceAll('"', " ")}"`);
  url.searchParams.set("mode", "artlist");
  url.searchParams.set("format", "json");
  url.searchParams.set("sort", "datedesc");
  url.searchParams.set("timespan", "2d");
  url.searchParams.set("maxrecords", String(MAX_RECORDS));
  return url.href;
}

function readHeadlines(body: string, now: number): NewsHeadline[] {
  const found: NewsHeadline[] = [];
  for (const entry of parseAnswer(body).articles.slice(0, MAX_RECORDS)) {
    const article = Article.safeParse(entry);
    if (!article.success) continue;
    const url = httpsUrl(article.data.url);
    const title = plainTitle(article.data.title);
    if (!url || !title) continue;
    const seenAt = seenTime(article.data.seendate);
    if (seenAt !== null && (seenAt < now - 3 * DAY_MS || seenAt > now + DAY_MS)) continue;
    found.push({
      title,
      source: url.hostname.replace(/^www\./, ""),
      url: url.href,
      publishedAt: seenAt === null ? null : new Date(seenAt).toISOString(),
    });
  }
  return found;
}

/** A refusal comes as a sentence with status 200, and titles can break the JSON around them. */
function parseAnswer(body: string): z.infer<typeof Answer> {
  const repaired = body
    .replace(/\p{Cc}/gu, " ")
    .replace(/\\(?:(["\\/bfnrt]|u[\da-fA-F]{4})|)/g, (match, valid) => (valid ? match : ""));
  let answer: unknown;
  try {
    answer = JSON.parse(repaired);
  } catch {
    // The parser's own message quotes the answer, which can repeat what was searched for.
    throw new Error("The news search did not answer with JSON");
  }
  const parsed = Answer.safeParse(answer);
  if (!parsed.success) throw new Error("The news search answered in an unknown shape");
  return parsed.data;
}

function httpsUrl(value: string): URL | null {
  const url = URL.parse(value);
  return url?.protocol === "https:" && !url.username && !url.password ? url : null;
}

/** `20270110T120000Z` as a time. */
function seenTime(value: string | undefined): number | null {
  const parts = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(value ?? "");
  if (!parts) return null;
  const [, year, month, day, hour, minute, second] = parts;
  const at = Date.parse(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
  return Number.isNaN(at) ? null : at;
}

function plainTitle(value: string): string {
  return (
    decodeHtmlEntities(value)
      .replace(/<\/?[a-z!][^>]*>/gi, " ")
      // Control characters, and the marks that reorder the text around them.
      .replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu, " ")
      .replace(/\s+/g, " ")
      // GDELT puts a space around every mark.
      .replace(/ ([,.:;])(?= |$)/g, "$1")
      .trim()
  );
}
