import { useEffect, useSyncExternalStore } from "react";
import { isForegroundState, subscribeAppState } from "../platform/app-foreground";
import { createDevicePreference } from "../preferences/device-preference";

/** Back after this long feels like opening the app. Reading an article and coming back does not. */
export const NEWS_AWAY_MS = 5 * 60_000;

const opening = createDevicePreference<number>({
  key: "rakazo.homeNewsOpening",
  parse: (raw) => {
    const count = Number(raw);
    return Number.isSafeInteger(count) && count > 0 ? count : 0;
  },
  serialize: String,
});

let counted = false;
let counting: Promise<void> | undefined;
let leftAt: number | null = null;

async function countOpening(): Promise<void> {
  await opening.load();
  counted = true;
  await opening.set(opening.get() + 1);
}

/** Counts this opening once, however many screens ask, then again after each longer absence. */
export function startNewsOpenings(): Promise<void> {
  if (counting) return counting;
  subscribeAppState((state) => {
    if (!isForegroundState(state)) {
      leftAt ??= Date.now();
      return;
    }
    if (leftAt !== null && Date.now() - leftAt >= NEWS_AWAY_MS) void countOpening();
    leftAt = null;
  });
  counting = countOpening();
  return counting;
}

/** Which opening of the app this is, or null until this one is counted. */
export const newsOpening = () => (counted ? opening.get() : null);

export function useNewsOpening(): number | null {
  useEffect(() => {
    void startNewsOpenings();
  }, []);
  return useSyncExternalStore(opening.subscribe, newsOpening, newsOpening);
}
