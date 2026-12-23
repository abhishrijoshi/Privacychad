import { Trans, useLingui } from "@lingui/react/macro";
import { HOME_NEWS_PLACE_MAX_LENGTH } from "@rakazo/contracts";
import { homeNewsLines } from "@rakazo/core";
import { Input } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { MapPin, Newspaper } from "lucide-react";
import type { FormEvent } from "react";
import { useState } from "react";
import { useSpaceQueries } from "../lib/query/query";
import { useLab } from "../lib/use-lab";
import { homeNewsPlace, newsOpening } from "./today-news-place";

const NEWS_STALE_MS = 15 * 60_000;
const PLACE_MIN_LENGTH = 2;

/** Three small headlines about a town the person typed, or one quiet line that offers to add one. */
export function TodayNews() {
  const { t } = useLingui();
  const labOn = useLab("news");
  const place = homeNewsPlace.use();
  const queries = useSpaceQueries();
  const [editing, setEditing] = useState(false);
  const [opening] = useState(newsOpening);
  const news = useQuery({
    ...queries.home.news.queryOptions({ input: { place } }),
    enabled: labOn && place.length >= PLACE_MIN_LENGTH,
    staleTime: NEWS_STALE_MS,
    refetchOnMount: true,
    retry: false,
  });

  if (!labOn) return null;
  if (editing) return <PlaceForm place={place} onClose={() => setEditing(false)} />;
  if (!place)
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="h-soft -ms-1 flex min-h-11 items-center gap-2.5 rounded-xl px-1 text-body-lg hover:text-(--h-ink)"
      >
        <MapPin size={16} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
        <Trans>Add your town for local news</Trans>
      </button>
    );
  // News is a side dish: a server without it, or one that could not fetch it, shows nothing.
  if (!news.data) return null;
  const lines = homeNewsLines(news.data.items, opening);
  return (
    <div className="h-soft flex items-start gap-1">
      {lines.length > 0 ? (
        <ul aria-label={t`News for ${place}`} className="min-w-0 flex-1">
          {lines.map((item) => (
            <li key={item.id}>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                title={item.fullTitle ?? item.title}
                className="group flex min-h-7 min-w-0 items-center gap-2.5 rounded-lg text-body-lg max-sm:py-1 pointer-coarse:min-h-11"
              >
                <Newspaper
                  size={16}
                  strokeWidth={1.8}
                  aria-hidden="true"
                  className="shrink-0 opacity-75"
                />
                {/* Side by side where a headline still has room to be read, else one over the other. */}
                <span className="flex min-w-0 flex-col sm:flex-row sm:items-center sm:gap-2.5">
                  <span
                    dir="auto"
                    className="line-clamp-2 group-hover:text-(--h-ink) group-hover:underline group-hover:underline-offset-3"
                  >
                    {item.title}
                  </span>
                  <span className="truncate text-body-sm sm:max-w-[40%] sm:shrink-0">
                    {item.source}
                  </span>
                </span>
                <span className="sr-only">
                  <Trans>Opens in a new tab</Trans>
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {/* Always here once a town is set, so a misspelled one that finds nothing can be fixed. */}
      <button
        type="button"
        onClick={() => setEditing(true)}
        aria-label={t`Change your town, now ${place}`}
        title={place}
        className={`grid size-11 shrink-0 place-items-center rounded-full hover:text-(--h-ink) ${lines.length > 0 ? "-my-2" : "-ms-3"}`}
      >
        <MapPin size={16} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  );
}

function PlaceForm({ place, onClose }: { place: string; onClose: () => void }) {
  const { t } = useLingui();
  const [text, setText] = useState(place);
  const typed = text.trim();
  // An emptied box takes the town away again.
  const ready = typed.length >= PLACE_MIN_LENGTH || (typed === "" && place !== "");
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    homeNewsPlace.set(typed);
    onClose();
  };
  return (
    <form
      onSubmit={save}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) onClose();
      }}
      className="flex max-w-md flex-wrap items-center gap-2 py-1"
    >
      <Input
        autoFocus
        size="xl"
        value={text}
        maxLength={HOME_NEWS_PLACE_MAX_LENGTH}
        onChange={(event) => setText(event.target.value)}
        aria-label={t`Your town`}
        placeholder={t`Your town`}
        autoComplete="address-level2"
        className="min-w-40 flex-1 border-(--h-line) bg-(--h-card) text-(--h-ink)"
      />
      <button type="submit" disabled={!ready} className="h-button text-body-lg disabled:opacity-50">
        <Trans>Save</Trans>
      </button>
      <button type="button" onClick={onClose} className="h-soft min-h-11 px-2 text-body-lg">
        <Trans>Cancel</Trans>
      </button>
    </form>
  );
}
