import { createHash } from "node:crypto";
import type { NewsHeadline, NewsSource } from "@rakazo/adapter-kit";
import { HOME_NEWS_MAX_ITEMS, HomeNewsItem } from "@rakazo/contracts";
import { ClientError, sliceWellFormed } from "@rakazo/core";
import { warnExpectedFailure } from "@rakazo/logging";

const FRESH_MS = 30 * 60_000;
/** While the source is down, headlines this old are still better than none. */
const STALE_MS = 24 * 60 * 60_000;
/** A source that just failed is left alone this long, and asking meanwhile uses up no search. */
const FAILED_MS = 2 * 60_000;
const MAX_PLACES = 200;
const TITLE_MAX_LENGTH = 300;
/** Searches one person can cause; answers the server already has are not counted. */
const SEARCHES_PER_PERSON = 10;
const SEARCHES_WINDOW_MS = 10 * 60_000;

export type HomeNews = {
  /** Headlines about a typed place. `userId` only counts searches; the source never sees it. */
  about(userId: string, place: string): Promise<HomeNewsItem[]>;
};

export class HomeNewsUnavailableError extends ClientError {
  constructor(options?: ErrorOptions) {
    super(
      "SERVICE_UNAVAILABLE",
      "News is unavailable. Try again later.",
      "HOME_NEWS_UNAVAILABLE",
      options,
    );
    this.name = "HomeNewsUnavailableError";
  }
}

export function createHomeNews(source: NewsSource, now: () => number = Date.now): HomeNews {
  const cache = new Map<string, { items: HomeNewsItem[]; at: number }>();
  const inFlight = new Map<string, Promise<HomeNewsItem[]>>();
  const searches = new Map<string, number[]>();
  const failures = new Map<string, number>();

  const allowSearch = (userId: string) => {
    const since = now() - SEARCHES_WINDOW_MS;
    for (const [id, times] of searches) if ((times.at(-1) ?? 0) <= since) searches.delete(id);
    const recent = (searches.get(userId) ?? []).filter((at) => at > since);
    if (recent.length >= SEARCHES_PER_PERSON)
      throw new ClientError("TOO_MANY_REQUESTS", "Too many news searches. Try again later.");
    searches.set(userId, [...recent, now()]);
  };

  const search = async (place: string) => {
    try {
      const items = homeNewsItems(await source.headlines(place));
      cache.delete(place);
      failures.delete(place);
      cache.set(place, { items, at: now() });
      // Oldest answer first.
      if (cache.size > MAX_PLACES) cache.delete(cache.keys().next().value!);
      return items;
    } catch (error) {
      failures.delete(place);
      failures.set(place, now());
      if (failures.size > MAX_PLACES) failures.delete(failures.keys().next().value!);
      const unavailable = new HomeNewsUnavailableError({ cause: error });
      warnExpectedFailure("news search failed", unavailable);
      const last = cache.get(place);
      if (last && now() - last.at < STALE_MS) return last.items;
      throw unavailable;
    }
  };

  return {
    async about(userId, typed) {
      const place = searchedPlace(typed);
      const cached = cache.get(place);
      if (cached && now() - cached.at < FRESH_MS) return cached.items;
      const pending = inFlight.get(place);
      if (pending) return pending;
      if (now() - (failures.get(place) ?? Number.NEGATIVE_INFINITY) < FAILED_MS) {
        if (cached && now() - cached.at < STALE_MS) return cached.items;
        throw new HomeNewsUnavailableError();
      }
      allowSearch(userId);
      const found = search(place).finally(() => inFlight.delete(place));
      inFlight.set(place, found);
      return found;
    },
  };
}

/** The place as it is searched for: its words alone, so one town typed two ways is one search. */
function searchedPlace(typed: string): string {
  const place = typed
    .normalize("NFKC")
    .replace(/[^\p{L}\p{M}\p{N}.'’-]+/gu, " ")
    .trim()
    .toLowerCase();
  if ((place.match(/\p{L}/gu)?.length ?? 0) < 2)
    throw new ClientError("BAD_REQUEST", "Type the name of a place.");
  return place;
}

/** Newest first, one line per story: papers share agency reports under one title. */
function homeNewsItems(headlines: readonly NewsHeadline[]): HomeNewsItem[] {
  const seen = new Set<string>();
  return [...headlines]
    .sort((left, right) => (right.publishedAt ?? "").localeCompare(left.publishedAt ?? ""))
    .flatMap((headline) => {
      const item = HomeNewsItem.safeParse({
        ...headline,
        id: createHash("sha256").update(headline.url).digest("base64url").slice(0, 22),
        title:
          headline.title.length > TITLE_MAX_LENGTH
            ? `${sliceWellFormed(headline.title, TITLE_MAX_LENGTH - 1)}…`
            : headline.title,
      });
      const story = headline.title
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
        .trim();
      if (!item.success || !story || seen.has(story)) return [];
      seen.add(story);
      return [item.data];
    })
    .slice(0, HOME_NEWS_MAX_ITEMS);
}
