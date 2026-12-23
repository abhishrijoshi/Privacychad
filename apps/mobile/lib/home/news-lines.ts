import type { HomeNewsItem } from "@rakazo/contracts";
import { hasLab } from "@rakazo/contracts";
import { homeNewsLines } from "@rakazo/core";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { queryClient, rpcQuery } from "../query/query";
import { useNewsOpening } from "./news-opening";
import { newsPlacePreference } from "./news-place";

/** Headlines do not move by the minute, so going between tabs does not ask again. */
const NEWS_STALE_MS = 30 * 60_000;

export type HomeNews = {
  /** The person turned news on in Labs; otherwise Today shows nothing about it. */
  on: boolean;
  /** Undefined until the saved town has been read. */
  place: string | null | undefined;
  /** This opening's lines. */
  lines: HomeNewsItem[];
  state: "loading" | "ready" | "failed";
  refresh: () => Promise<unknown>;
};

function useNewsPlace(): string | null | undefined {
  const place = useSyncExternalStore(
    newsPlacePreference.subscribe,
    newsPlacePreference.get,
    newsPlacePreference.get,
  );
  const [read, setRead] = useState(false);
  useEffect(() => {
    let gone = false;
    void newsPlacePreference.load().then(() => {
      if (!gone) setRead(true);
    });
    return () => {
      gone = true;
    };
  }, []);
  return read ? place : undefined;
}

/** Headlines for the town the person typed. Without a town nothing is asked of the server. */
export function useHomeNews(): HomeNews {
  const focused = useIsFocused();
  const on = hasLab(useQuery(rpcQuery("me"), queryClient).data?.labs, "news");
  const opening = useNewsOpening();
  const place = useNewsPlace();
  const enabled = focused && on && Boolean(place);
  const news = useQuery(
    { ...rpcQuery("home/news", { place: place ?? "" }), enabled, staleTime: NEWS_STALE_MS },
    queryClient,
  );
  const { refetch, isStale } = news;
  const outdated = enabled && isStale;
  // Coming back to an app that stayed in memory mounts nothing, so its old
  // headlines are read again, once for that opening rather than each time they age.
  useEffect(() => {
    if (opening !== null && outdated) void refetch({ cancelRefetch: false });
  }, [opening]);
  const lines = useMemo(
    () => (opening === null ? [] : homeNewsLines(news.data?.items ?? [], opening)),
    [news.data, opening],
  );
  return {
    on,
    place,
    lines,
    state: news.data && opening !== null ? "ready" : news.isError ? "failed" : "loading",
    refresh: refetch,
  };
}
