import type { BotBrowser, BotBrowserTab } from "@rakazo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Globe } from "lucide-react";
import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { useSpaceQueries } from "../lib/query/query";
import { useNearViewport } from "../lib/use-near-viewport";

/** How often a working agent's picture is drawn again while someone looks at it. */
const PICTURE_REFRESH_MS = 20_000;

/** Whether the element is on screen now, so a picture scrolled away costs nothing. */
function useOnScreen(ref: RefObject<Element | null>) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) =>
      setShown(entries.at(-1)?.isIntersecting ?? false),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return shown;
}

/** A still of the tab in front, read once it scrolls near and again while its agent works. */
export function ScreenPicture({
  browser,
  tab,
  live,
}: {
  browser: BotBrowser;
  tab: BotBrowserTab | null;
  /** The agent may be changing what is on it. */
  live: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const near = useNearViewport(ref);
  const shown = useOnScreen(ref);
  const queries = useSpaceQueries();
  const tabId = tab?.id ?? null;
  const { data, refetch } = useQuery({
    ...queries.computer.browserTabImage.queryOptions({
      input: { botId: browser.botId, tabId: tabId ?? "" },
    }),
    enabled: near && browser.open && tabId !== null,
    staleTime: 15_000,
    gcTime: 0,
    refetchOnMount: "always",
    // A hidden browser window pauses this by itself.
    refetchInterval: live && shown ? PICTURE_REFRESH_MS : false,
  });
  // A tab that was never in front may draw too late for the first still.
  const undrawn = data !== undefined && !data.image;
  const askedAgain = useRef(false);
  useEffect(() => {
    if (!undrawn || askedAgain.current) return;
    askedAgain.current = true;
    void refetch();
  }, [undrawn, refetch]);
  return (
    <span
      ref={ref}
      className="hp-shot flex aspect-[16/10] w-full items-center justify-center overflow-hidden"
    >
      {data?.image ? (
        <img src={data.image} alt="" className="size-full object-cover object-top" />
      ) : (
        <Globe size={24} strokeWidth={1.5} aria-hidden="true" />
      )}
    </span>
  );
}
